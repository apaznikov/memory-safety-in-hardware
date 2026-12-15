/* emu.js: a user-mode emulator for the course's Capstone program images (the .dom files that ran on the board).
 *
 * Plain JavaScript, no build step, no libraries. It runs as a Web Worker (see the end of the file); the site's
 * Chapter 3 panel and the build's gate (site-src/emu_gate.py) both talk to it through that one entry.
 *
 * Where the rules come from:
 *  - the capability checks and their cause numbers, and the encodings of the instructions it lists (movc, cincoffset,
 *    scc, lcc, shrink, ldc, stc): the public Capstone ISA reference;
 *  - the compressed bounds format, the loader for .dom images, the instructions the allocator uses to derive a
 *    capability with its own lifetime and to end it (opcode 1011011, funct7 0x51, 0x52, 0x54; the reference's own
 *    REVOKE works through revocation capabilities instead), the lifetime rules, shrinkto, the system calls and the
 *    diagnostic line: the course's QEMU model and Linux kernel, which ran the recorded programs.
 * Anything no recorded run reaches (other system calls, other causes, ebreak, counters) stops the run with a message
 * instead of a guess. Timing is not modelled.
 *
 * The build checks this file against the QEMU records of every image at every build, and checks that three mutants
 * (opts.mutant: 'nobounds', 'nolive', 'notag', each switching one check off) disagree with them. The page never sets
 * a mutant. */
(function (global) {
'use strict';
const M64 = (1n << 64n) - 1n;
const ADDR_BITS = 38n;
const ADDR_MASK = (1n << ADDR_BITS) - 1n;
const PAGE = 4096;
const LINK_ADDRESS = 0x10000;
const sx = (v, bits) => BigInt.asIntN(bits, v);          // signed view
const ux = (v) => BigInt.asUintN(64, v);
const N = (b) => Number(b);

/* The shell environment the boot script's programs started with. Only its size shows in a run (it moves the initial
   stack), so these strings are calibrated to the records, not read from them. */
const ENV = ['HOME=/', 'TERM=linux', 'PWD=/tmp/run', 'OLDPWD=/', 'SHLVL=1'];
const MAX_INSNS = 5000000;   // a run stops here: about 2 s at the measured speed; the programs need under 10,000
const KILLED = { 24: true, 25: true, 28: true };   // the causes the records show the kernel killing a program for

/* ---------- compressed bounds: a capability's base and end as stored in its 16 bytes ---------- */
function clz64(x) { let n = 0; for (let b = 63n; b >= 0n; b--) { if ((x >> b) & 1n) return n; n++; } return 64; }
function compressBounds(base, end) {   // the 27-bit bounds field
  const len = ux(end - base);
  const lz = (len >> 13n) ? BigInt(63 - clz64(len)) : 12n;
  let E = lz - 12n, iE, B, T;
  if (E === 0n && ((len >> 12n) & 1n) === 0n) {
    iE = 0n; B = base & ((1n << 14n) - 1n); T = end & ((1n << 12n) - 1n);
  } else {
    iE = 1n;
    const g = 1n << (E + 3n), q = len >> (E + 3n), sr = base & (g - 1n), lr = len & (g - 1n);
    if ((q === 1023n && (sr | lr) !== 0n) || (q === 1022n && sr + lr > g)) E += 1n;
    B = (base >> E) & ~7n;
    T = ux(end >> E) & ~7n;
    if (end & ((1n << (E + 3n)) - 1n)) T += 8n;
    B |= E & 7n; T |= (E >> 3n) & 7n;
  }
  const bE = B & 7n, b = (B >> 3n) & 2047n, tE = T & 7n, t = (T >> 3n) & 511n;
  return bE | (b << 3n) | (tE << 14n) | (t << 17n) | (iE << 26n);
}
function decodeBounds(other, cursor) {
  const bE = other & 7n, b = (other >> 3n) & 2047n, tE = (other >> 14n) & 7n, tt = (other >> 17n) & 511n, iE = (other >> 26n) & 1n;
  let E, B = b << 3n, T = tt << 3n, msb;
  if (iE) { E = (tE << 3n) | bE; msb = 1n; } else { E = 0n; T |= tE; B |= bE; msb = 0n; }
  const carry = (T & 4095n) < (B & 4095n) ? 1n : 0n;
  T |= (((B >> 12n) + carry + msb) & 3n) << 12n;
  const span = E + 14n < 64n ? (1n << (E + 14n)) : 0n;
  const win = span ? ux(~(span - 1n)) : 0n;
  let bb = ux((cursor & win) | (B << E)), tt2 = ux((cursor & win) | (T << E));
  const A3 = E + 11n < 64n ? (cursor >> (E + 11n)) & 7n : 0n;
  const B3 = (B >> 11n) & 7n, T3 = (T >> 11n) & 7n, R = (B3 - 1n) & 7n;
  if (A3 >= R && T3 < R) tt2 = ux(tt2 + span); else if (A3 < R && T3 >= R) tt2 = ux(tt2 - span);
  if (A3 >= R && B3 < R) bb = ux(bb + span); else if (A3 < R && B3 >= R) bb = ux(bb - span);
  return [bb, tt2];
}
/* A cursor move keeps the capability only if its bounds decode the same at the new cursor; otherwise the result is a
   plain integer. No recorded run reaches that case. */
function representable(cursor, base, end, newCursor) {
  if (newCursor >> ADDR_BITS) return false;
  const other = compressBounds(base, end);
  const [b0, e0] = decodeBounds(other, cursor & ADDR_MASK);
  const [b1, e1] = decodeBounds(other, newCursor);
  return b0 === b1 && e0 === e1;
}

/* ---------- the machine ---------- */
class Fault extends Error { constructor(cause, tval, msg) { super(msg || ('cause ' + cause)); this.cause = cause; this.tval = tval; } }
class Exit extends Error { constructor(kind, code) { super(kind); this.kind = kind; this.code = code; } }
class NotModelled extends Error { }

class Machine {
  constructor(opts) {
    this.opts = opts || {};
    this.mutant = this.opts.mutant || '';
    this.pages = new Map();       // page index -> Uint8Array
    this.vmas = [];               // mapped ranges {start, end}, sorted
    this.tags = new Map();        // 16-byte granule address -> the capability stored there {cur, base, end, node}
    this.tag = new Array(32).fill(false);
    this.v = new Array(32).fill(0n);     // integer value, or the cursor of a capability
    this.cb = new Array(32).fill(0n);    // capability base
    this.ce = new Array(32).fill(0n);    // capability end
    this.cn = new Array(32).fill(null);  // capability lifetime
    this.hi = new Array(32).fill(0n);    // the upper 8 bytes an untagged ldc brought into a register
    this.pc = 0n;
    this.csr = { frm: 0n, fflags: 0n };
    this.out = [];                // everything printed, in order: {fd: 1 | 2 | 'diag', text}
    this.nextId = 2;              // lifetime ids are internal: they are never shown
    this.insns = 0;
    this.reservation = null;
    this.blocks = [];             // memory blocks, each with its own lifetime: {start, bytes, node}
    this.access = null;           // the memory access being checked: {rs1, imm, size, isStore}
    this.trace = this.opts.trace || null;
  }
  /* lifetimes: a capability is usable while its lifetime is live; revoking one ends it and every lifetime derived
     from it */
  newNode(parent) {
    const n = { id: this.nextId++, gen: 0, parent, kids: [], live: true };
    if (parent) parent.kids.push(n);
    return n;
  }
  kill(n) { const st = [n]; while (st.length) { const x = st.pop(); if (x.live) { x.live = false; for (const k of x.kids) st.push(k); } } }

  /* ----- memory ----- */
  mapped(a) { for (const m of this.vmas) if (a >= m.start && a < m.end) return true; return false; }
  map(start, len) {
    this.vmas.push({ start, end: start + len }); this.vmas.sort((x, y) => x.start - y.start);
    const out = [];
    for (const m of this.vmas) { const l = out[out.length - 1]; if (l && l.end >= m.start) l.end = Math.max(l.end, m.end); else out.push({ ...m }); }
    this.vmas = out;
  }
  unmap(start, len) {
    const end = start + len, out = [];
    for (const m of this.vmas) {
      if (m.end <= start || m.start >= end) { out.push(m); continue; }
      if (m.start < start) out.push({ start: m.start, end: start });
      if (m.end > end) out.push({ start: end, end: m.end });
    }
    this.vmas = out;
    for (let p = start; p < end; p += PAGE) this.pages.delete(p / PAGE);
    for (const g of [...this.tags.keys()]) if (g >= start && g < end) this.tags.delete(g);
  }
  // Linux's top-down search for free address space below the mmap base (the loader asks for no randomisation)
  unmappedArea(len) {
    let top = this.mmapBase;
    const vs = [...this.vmas].sort((a, b) => b.start - a.start);
    for (const m of vs) {
      if (m.start >= top) continue;
      if (m.end <= top && top - m.end >= len) return top - len;
      top = Math.min(top, m.start);
    }
    if (top - PAGE >= len) return top - len;
    throw new NotModelled('out of address space');
  }
  page(a) {
    const pi = Math.floor(a / PAGE);
    let p = this.pages.get(pi);
    if (!p) {
      if (!this.mapped(a)) throw new NotModelled('an access to unmapped memory at 0x' + a.toString(16));
      p = new Uint8Array(PAGE); this.pages.set(pi, p);
    }
    return p;
  }
  rb(a) { return this.page(a)[a % PAGE]; }
  wb(a, x) { this.page(a)[a % PAGE] = x; }
  read(a, n) {    // little-endian, unsigned
    let r = 0n;
    for (let i = n - 1; i >= 0; i--) r = (r << 8n) | BigInt(this.rb(a + i));
    return r;
  }
  write(a, n, val) { for (let i = 0; i < n; i++) { this.wb(a + i, Number(val & 0xffn)); val >>= 8n; } }
  clearTags(a, n) { if (!this.tags.size) return; for (let g = a - (a % 16); g < a + n; g += 16) this.tags.delete(g); }
  // a plain load of bytes 0..7 of a granule holding a capability reads its 38-bit cursor
  plainLoad(a, n) {
    let raw = this.read(a, n);
    for (let k = 0; k < n; k++) {
      const off = (a + k) % 16, g = a + k - off;
      if (off < 8 && this.tags.has(g)) {
        const word = this.read(g, 8) & ADDR_MASK;
        const byte = (word >> BigInt(8 * off)) & 0xffn;
        raw = (raw & ~(0xffn << BigInt(8 * k))) | (byte << BigInt(8 * k));
      }
    }
    return raw;
  }
  storeCapWords(a, c) {   // the 16-byte memory format: cursor and bounds in the low word, lifetime id in the high word
    const other = compressBounds(c.base, c.end);
    const lo = ((other & ((1n << 26n) - 1n)) << ADDR_BITS) | (c.cur & ADDR_MASK);
    const hi = (BigInt(c.node ? c.node.gen : 0) << 32n) | (BigInt(c.node ? c.node.id : 0) << 1n) | (other >> 26n);
    this.write(a, 8, lo); this.write(a + 8, 8, hi);
  }

  /* ----- registers ----- */
  setX(i, val) { if (i) { this.tag[i] = false; this.v[i] = ux(val); this.cn[i] = null; } }      // keeps hi
  setScalar(i, val) { if (i) { this.tag[i] = false; this.v[i] = ux(val); this.hi[i] = 0n; this.cn[i] = null; } }
  setCap(i, cur, base, end, node) {
    if (!i) return;
    if (cur >> ADDR_BITS) return this.setScalar(i, cur);
    this.tag[i] = true; this.v[i] = cur; this.cb[i] = base; this.ce[i] = end; this.cn[i] = node;
  }
  capOf(i) { return { cur: this.v[i], base: this.cb[i], end: this.ce[i], node: this.cn[i] }; }
  copyReg(d, s) { if (!d) return; this.tag[d] = this.tag[s]; this.v[d] = this.v[s]; this.cb[d] = this.cb[s]; this.ce[d] = this.ce[s]; this.cn[d] = this.cn[s]; this.hi[d] = this.hi[s]; }

  /* The access check, in the ISA's order: a capability at all (cause 24), a live lifetime (25), inside the bounds (28).
     ldc and stc also need 16-byte alignment. Each refusal also prints QEMU's diagnostic line. */
  check(rs1, imm, size, isStore, insn) {
    const im = BigInt(imm);
    this.access = { rs1, imm, size, isStore };
    if (!this.tag[rs1] && (this.mutant !== 'notag' || !this.mapped(N(ux(this.v[rs1] + im))))) {
      const tval = ux(this.v[rs1] + im);
      this.diag(`[CAPSTONE] Cap mem access requires capability: pc = ${hex(this.pc)}, rs1 = x${rs1}, imm = ${imm}, value = ${hex(this.v[rs1])}, value_hi = ${hex(this.hi[rs1])}`);
      throw new Fault(24, tval);
    }
    if (!this.tag[rs1]) return N(ux(this.v[rs1] + im));   // mutant notag only
    const cur = this.v[rs1], base = this.cb[rs1], end = this.ce[rs1];
    if (this.mutant !== 'nolive' && (!this.cn[rs1] || !this.cn[rs1].live)) {
      this.diag(`[CAPSTONE] Cap mem access on revoked capability: pc = ${hex(this.pc)}, rs1 = x${rs1}, imm = ${imm}, cursor = ${hex(cur)}, bounds = (${hex(base)}, ${hex(end)})`);
      throw new Fault(25, ux(cur + im));
    }
    const addr = ux(cur + im), sz = BigInt(size);
    if (size === 16 && (addr & 15n)) throw new Fault(isStore ? 6 : 4, addr);
    if (this.mutant !== 'nobounds' && !(base <= addr && addr <= end && sz <= end - addr)) {
      this.diag(`[CAPSTONE] Cap mem access OOB: insn = ${(insn >>> 0).toString(16).padStart(8, '0')}, pc = ${hex(this.pc)}, rs1 = x${rs1}, cursor = ${hex(cur)}, imm = ${imm}, addr = ${hex(addr)}, size = ${size}, bounds = (${hex(base)}, ${hex(end)})`);
      throw new Fault(28, addr);
    }
    return N(addr);
  }
  diag(line) { this.out.push({ fd: 'diag', text: line + '\n' }); }

  /* ----- loading a .dom image, as the course's kernel does ----- */
  load(bytes, argv, envp) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u64 = (o) => dv.getBigUint64(o, true);
    if (dv.getUint32(0, true) !== 0x464c457f || dv.getUint16(18, true) !== 259) throw new NotModelled('not a Capstone program image');
    const entry = N(u64(24)), phoff = N(u64(32)), phnum = dv.getUint16(56, true);
    const shoff = N(u64(40)), shnum = dv.getUint16(60, true), shstrndx = dv.getUint16(62, true);
    const loads = [];
    for (let i = 0; i < phnum; i++) {
      const o = phoff + 56 * i;
      if (dv.getUint32(o, true) !== 1) continue;
      loads.push({ off: N(u64(o + 8)), vaddr: N(u64(o + 16)), filesz: N(u64(o + 32)), memsz: N(u64(o + 40)) });
    }
    const [text, data] = loads;
    // the image's .capstone_domreq section sets the stack size (default 1 MiB); its symbol table names functions
    let stackBytes = 1 << 20;
    const strOff = N(u64(shoff + 64 * shstrndx + 24));
    const name = (o) => { let s = '', p = o; while (bytes[p]) s += String.fromCharCode(bytes[p++]); return s; };
    const sections = [];
    for (let i = 0; i < shnum; i++) {
      const o = shoff + 64 * i;
      sections.push({ name: name(strOff + dv.getUint32(o, true)), type: dv.getUint32(o + 4, true), addr: N(u64(o + 16)), off: N(u64(o + 24)), size: N(u64(o + 32)), link: dv.getUint32(o + 40, true) });
    }
    for (const s of sections) {
      if (s.name === '.capstone_domreq') { const req = N(u64(s.off + 16)); stackBytes = pow2(Math.max(req, PAGE)); }
    }
    this.symbols = [];
    const symtab = sections.find((s) => s.type === 2);
    if (symtab) {
      const strs = sections[symtab.link];
      for (let o = symtab.off; o + 24 <= symtab.off + symtab.size; o += 24) {
        const nm = name(strs.off + dv.getUint32(o, true)), shndx = dv.getUint16(o + 6, true), value = N(u64(o + 8));
        const sec = sections[shndx];
        if (nm && !nm.startsWith('.') && !nm.startsWith('$') && sec && sec.name === '.text') this.symbols.push({ name: nm, value });
      }
      this.symbols.sort((a, b) => a.value - b.value);
    }
    const pageAlign = (x) => Math.ceil(x / PAGE) * PAGE;
    const imageBytes = pow2(text.memsz + pageAlign(data.memsz));
    this.mmapBase = 0x3ff8000000;   // the top of the sv39 user address space minus the 128 MiB stack gap; no randomisation
    const reserve = (bytes, align) => {
      const raw = this.unmappedArea(bytes + align - PAGE);
      const base = Math.ceil(raw / align) * align;
      this.map(base, bytes);
      return base;
    };
    const base = reserve(imageBytes, imageBytes);
    for (let i = 0; i < text.memsz; i++) this.wb(base + i, bytes[text.off + i]);
    for (let i = 0; i < data.filesz; i++) this.wb(base + text.memsz + i, bytes[data.off + i]);
    const stack = reserve(stackBytes, stackBytes), top = stack + stackBytes;
    // the initial stack: argc | argv cells | 0 | envp cells | 0 | auxv (16-byte cells) | 16 random bytes | strings
    const strs = argv.concat(envp), argc = argv.length, envc = envp.length;
    const cells = 1 + argc + 1 + envc + 1 + 2 * 10;
    const random = cells * 16; let used = random + 16; let align = 16;
    let need = used + 64;
    const enc = strs.map((s) => new TextEncoder().encode(s + '\0'));
    for (const e of enc) need += 2 * reprRound(e.length) + 16;
    const buf = new Uint8Array(need); const bdv = new DataView(buf.buffer);
    const ptrs = [];
    bdv.setBigUint64(0, BigInt(argc), true);
    let argv0 = 0, argv0len = 0;
    enc.forEach((e, i) => {
      const length = reprRound(e.length), gran = reprGranule(length);
      used = Math.ceil(used / gran) * gran; align = Math.max(align, gran);
      buf.set(e, used);
      if (!i) { argv0 = used; argv0len = length; }
      ptrs.push({ cell: i < argc ? 1 + i : 2 + i, target: used, length });
      used += length;
    });
    // the 16 bytes behind AT_RANDOM: no program's output depends on them (checked with other bytes)
    buf.set(new Uint8Array(16).map((_, i) => (i * 37 + 11) & 255), random);
    let cell = 1 + argc + 1 + envc + 1;
    const aux = (t, val) => { bdv.setBigUint64(16 * cell, BigInt(t), true); bdv.setBigUint64(16 * (cell + 1), BigInt(val), true); cell += 2; };
    aux(6, PAGE); aux(17, 100); aux(11, 0); aux(12, 0); aux(13, 0); aux(14, 0); aux(23, 0);
    ptrs.push({ cell: cell + 1, target: random, length: 16 }); aux(25, random);
    ptrs.push({ cell: cell + 1, target: argv0, length: argv0len }); aux(31, argv0);
    aux(0, 0);
    const stBytes = Math.ceil(used / align) * align;
    if (stBytes > stackBytes / 2) throw new NotModelled('the arguments do not fit on the stack');
    const sp = top - stBytes;
    for (const p of ptrs) bdv.setBigUint64(16 * p.cell, BigInt(sp + p.target), true);
    for (let i = 0; i < stBytes; i++) this.wb(sp + i, buf[i]);
    // one block, with its own lifetime, for the image and one for the stack; the pointer cells are capabilities
    // into the stack block
    const imgNode = this.newNode(null), stkNode = this.newNode(null);
    for (const p of ptrs) {
      const c = { cur: BigInt(sp + p.target), base: BigInt(sp + p.target), end: BigInt(sp + p.target + p.length), node: this.newNode(stkNode) };
      this.storeCapWords(sp + 16 * p.cell, c); this.tags.set(sp + 16 * p.cell, c);
    }
    this.blocks.push({ start: base, bytes: imageBytes, node: imgNode }, { start: stack, bytes: stackBytes, node: stkNode });
    this.setCap(2, BigInt(sp), BigInt(stack), BigInt(top), stkNode);
    this.setCap(3, BigInt(base), BigInt(base), BigInt(base + imageBytes), imgNode);
    this.pc = BigInt(base + entry - text.vaddr);
    this.image = { base, textEnd: base + text.memsz, entry: base + entry - text.vaddr, linkBase: text.vaddr };
  }

  /* ----- system calls: only those the recorded runs make ----- */
  emit(fd, b) { this.out.push({ fd, text: new TextDecoder().decode(b) }); }
  syscall() {
    const nr = N(this.v[17]);
    const a = (i) => this.v[10 + i];
    const ret = (r) => this.setScalar(10, BigInt(r));
    switch (nr) {
      case 64: { // write(fd, buf, len): buf is a capability; the kernel reads through it
        const len = N(a(2)), fd = N(a(0));
        if (fd !== 1 && fd !== 2) break;
        if (!this.tag[11] || !this.cn[11].live) return ret(-14);
        const p = this.v[11];
        if (len && !(this.cb[11] <= p && p + BigInt(len) <= this.ce[11])) return ret(-14);
        const b = new Uint8Array(len); for (let i = 0; i < len; i++) b[i] = this.rb(N(p) + i);
        this.emit(fd, b); return ret(len);
      }
      case 66: { // writev: each iovec is {capability base (16 bytes), size_t len at +16}
        const fd = N(a(0));
        if (fd !== 1 && fd !== 2) break;
        if (!this.tag[11]) return ret(-14);
        let total = 0; const iov = N(this.v[11]);
        for (let i = 0; i < N(a(2)); i++) {
          const c = this.tags.get(iov + 32 * i); const len = N(this.read(iov + 32 * i + 16, 8));
          if (!len) continue;
          if (!c || !c.node.live || c.cur < c.base || c.cur + BigInt(len) > c.end) return ret(total || -14);
          const b = new Uint8Array(len); for (let k = 0; k < len; k++) b[k] = this.rb(N(c.cur) + k);
          this.emit(fd, b); total += len;
        }
        return ret(total);
      }
      case 29: { // ioctl(TIOCGWINSZ): the console is a terminal (stdout is then line-buffered)
        if (N(a(1)) !== 0x5413 || !this.tag[12]) break;
        const p = N(this.v[12]); this.write(p, 8, 0x0050_0018n); this.clearTags(p, 8); return ret(0);
      }
      case 96: return ret(64);   // set_tid_address: the thread id; no program prints it
      case 134: case 135: return ret(0);   // rt_sigaction, rt_sigprocmask
      case 93: case 94: throw new Exit('exit', N(a(0)) & 0xff);   // exit, exit_group
      case 222: { // mmap: a new block with its own lifetime; a0 gets a capability for it
        const len = Math.ceil(N(a(1)) / PAGE) * PAGE, flags = N(a(3));
        if (!(flags & 0x20) || (flags & 0x10) || (N(a(2)) & 4)) break;   // only anonymous, not fixed, not executable
        const align = Math.max(reprGranule(len), PAGE);
        let at = this.unmappedArea(len + align - PAGE); at = Math.ceil(at / align) * align;
        for (;;) {   // above any block (an unmapped page of a live block still belongs to it) or mapping
          const b = this.blocks.find((x) => x.start < at + len && x.start + x.bytes > at);
          const v = this.vmas.find((x) => x.start < at + len && x.end > at);
          if (!b && !v) break;
          at = Math.ceil(Math.max(b ? b.start + b.bytes : at, v ? v.end : at) / align) * align;
        }
        this.map(at, len);
        const node = this.newNode(null);
        this.blocks.push({ start: at, bytes: len, node });
        this.setCap(10, BigInt(at), BigInt(at), BigInt(at + len), node);
        return;
      }
      case 215: { // munmap: a block's lifetime ends with its last page
        const at = N(this.v[10] & ADDR_MASK), len = Math.ceil(N(a(1)) / PAGE) * PAGE;
        const b = this.blocks.find((x) => at >= x.start && at < x.start + x.bytes);
        if (!len || !b || !this.tag[10] || !this.cn[10].live) break;
        this.unmap(at, len);
        let present = false;
        for (let p = b.start; p < b.start + b.bytes; p += PAGE) if (this.mapped(p)) { present = true; break; }
        if (!present) { this.kill(b.node); this.blocks.splice(this.blocks.indexOf(b), 1); }
        return ret(0);
      }
      case 226: case 233: return ret(0);   // mprotect, madvise
    }
    throw new NotModelled('system call ' + nr);
  }

  /* ----- the interpreter ----- */
  run(maxInsns) {
    maxInsns = maxInsns || MAX_INSNS;
    try {
      for (;;) {
        if (this.insns >= maxInsns) return { kind: 'limit' };
        this.insns++;
        this.step();
      }
    } catch (e) {
      if (e instanceof Fault) return { kind: 'fault', cause: e.cause, tval: e.tval };
      if (e instanceof Exit) return { kind: e.kind, code: e.code };
      if (e instanceof NotModelled) return { kind: 'unmodelled', message: e.message };
      return { kind: 'error', message: String(e && e.message || e) };
    }
  }
  fetch(pc) { const p = N(pc); return (this.rb(p) | (this.rb(p + 1) << 8) | (this.rb(p + 2) << 16) | (this.rb(p + 3) << 24)) >>> 0; }
  step() {
    const pc = this.pc;
    const w = this.fetch(pc);
    this.access = null;
    if (this.trace) this.trace(this, w);
    if ((w & 3) !== 3) throw new Fault(2, BigInt(w));
    const op = w & 0x7f, rd = (w >> 7) & 31, f3 = (w >> 12) & 7, rs1 = (w >> 15) & 31, rs2 = (w >> 20) & 31, f7 = w >>> 25;
    const immI = w >> 20;
    const immS = ((w >> 25) << 5) | ((w >> 7) & 31);
    let next = pc + 4n;
    const X = this.v;
    switch (op) {
      case 0x37: this.setX(rd, BigInt(w & 0xfffff000 | 0)); break;                          // lui
      case 0x17: this.setX(rd, pc + BigInt(w & 0xfffff000 | 0)); break;                      // auipc: an integer
      case 0x6f: { // jal
        const imm = ((w >> 31) << 20) | (((w >> 12) & 0xff) << 12) | (((w >> 20) & 1) << 11) | (((w >> 21) & 0x3ff) << 1);
        this.setX(rd, next); next = ux(pc + BigInt(imm)); break;
      }
      case 0x67: { const t = ux(X[rs1] + BigInt(immI)) & ~1n; this.setX(rd, next); next = t; break; }  // jalr
      case 0x63: { // branches
        const imm = ((w >> 31) << 12) | (((w >> 7) & 1) << 11) | (((w >> 25) & 0x3f) << 5) | (((w >> 8) & 0xf) << 1);
        const a = X[rs1], b = X[rs2]; let t;
        switch (f3) {
          case 0: t = a === b; break; case 1: t = a !== b; break;
          case 4: t = sx(a, 64) < sx(b, 64); break; case 5: t = sx(a, 64) >= sx(b, 64); break;
          case 6: t = a < b; break; case 7: t = a >= b; break; default: throw new Fault(2, BigInt(w));
        }
        if (t) next = ux(pc + BigInt(imm));
        break;
      }
      case 0x03: { // loads, through a capability
        const size = [1, 2, 4, 8, 1, 2, 4][f3];
        if (size === undefined) throw new Fault(2, BigInt(w));
        const a = this.check(rs1, immI, size, false, w);
        let v = this.plainLoad(a, size);
        if (f3 < 3) v = ux(sx(v, size * 8));
        this.setX(rd, v); break;
      }
      case 0x23: { // stores, through a capability; a plain store clears the tags of the granules it touches
        const size = [1, 2, 4, 8][f3];
        if (size === undefined) throw new Fault(2, BigInt(w));
        const a = this.check(rs1, immS, size, true, w);
        this.write(a, size, X[rs2]); this.clearTags(a, size); break;
      }
      case 0x13: { // op-imm
        const a = X[rs1], imm = BigInt(immI), sh = BigInt((w >> 20) & 63); let r;
        switch (f3) {
          case 0: r = a + imm; break; case 2: r = sx(a, 64) < imm ? 1n : 0n; break; case 3: r = a < ux(imm) ? 1n : 0n; break;
          case 4: r = a ^ ux(imm); break; case 6: r = a | ux(imm); break; case 7: r = a & ux(imm); break;
          case 1: r = a << sh; break;
          case 5: r = (w >>> 30) & 1 ? ux(sx(a, 64) >> sh) : a >> sh; break;
        }
        this.setX(rd, ux(r)); break;
      }
      case 0x1b: { // op-imm-32
        const a = X[rs1], sh = BigInt((w >> 20) & 31); let r;
        switch (f3) {
          case 0: r = a + BigInt(immI); break; case 1: r = a << sh; break;
          case 5: r = (w >>> 30) & 1 ? (sx(a, 32) >> sh) : (BigInt.asUintN(32, a) >> sh); break;
          default: throw new Fault(2, BigInt(w));
        }
        this.setX(rd, ux(sx(r, 32))); break;
      }
      case 0x33: { // op
        const a = X[rs1], b = X[rs2]; let r;
        if (f7 === 1) {
          const sa = sx(a, 64), sb = sx(b, 64);
          switch (f3) {
            case 0: r = a * b; break;
            case 1: r = (sa * sb) >> 64n; break;
            case 2: r = (sa * b) >> 64n; break;
            case 3: r = (a * b) >> 64n; break;
            case 4: r = b === 0n ? -1n : (sa === -(1n << 63n) && sb === -1n) ? sa : sa / sb; break;
            case 5: r = b === 0n ? M64 : a / b; break;
            case 6: r = b === 0n ? sa : (sa === -(1n << 63n) && sb === -1n) ? 0n : sa % sb; break;
            case 7: r = b === 0n ? a : a % b; break;
          }
        } else {
          const sh = b & 63n;
          switch (f3) {
            case 0: r = f7 === 0x20 ? a - b : a + b; break;
            case 1: r = a << sh; break; case 2: r = sx(a, 64) < sx(b, 64) ? 1n : 0n; break; case 3: r = a < b ? 1n : 0n; break;
            case 4: r = a ^ b; break; case 5: r = f7 === 0x20 ? ux(sx(a, 64) >> sh) : a >> sh; break;
            case 6: r = a | b; break; case 7: r = a & b; break;
          }
        }
        this.setX(rd, ux(r)); break;
      }
      case 0x3b: { // op-32
        const a = X[rs1], b = X[rs2]; let r;
        const a32 = sx(a, 32), b32 = sx(b, 32), ua = BigInt.asUintN(32, a), ub = BigInt.asUintN(32, b), sh = b & 31n;
        if (f7 === 1) {
          switch (f3) {
            case 0: r = a32 * b32; break;
            case 4: r = b32 === 0n ? -1n : (a32 === -(1n << 31n) && b32 === -1n) ? a32 : a32 / b32; break;
            case 5: r = ub === 0n ? -1n : ua / ub; break;
            case 6: r = b32 === 0n ? a32 : (a32 === -(1n << 31n) && b32 === -1n) ? 0n : a32 % b32; break;
            case 7: r = ub === 0n ? ua : ua % ub; break;
            default: throw new Fault(2, BigInt(w));
          }
        } else {
          switch (f3) {
            case 0: r = f7 === 0x20 ? a - b : a + b; break;
            case 1: r = ua << sh; break;
            case 5: r = f7 === 0x20 ? a32 >> sh : ua >> sh; break;
            default: throw new Fault(2, BigInt(w));
          }
        }
        this.setX(rd, ux(sx(ux(r), 32))); break;
      }
      case 0x2f: { // atomics (W and D), through a capability
        const size = f3 === 2 ? 4 : 8, f5 = w >>> 27;
        const isStore = f5 !== 2;
        const a = this.check(rs1, 0, size, isStore, w);
        if (a % size) throw new Fault(isStore ? 6 : 4, BigInt(a));
        const ext = (v) => size === 4 ? ux(sx(v, 32)) : v;
        const old = ext(this.read(a, size));
        if (f5 === 2) { this.reservation = a; this.setX(rd, old); break; }               // lr
        if (f5 === 3) {                                                                     // sc
          if (this.reservation === a) { this.write(a, size, X[rs2]); this.clearTags(a, size); this.setX(rd, 0n); }
          else this.setX(rd, 1n);
          this.reservation = null; break;
        }
        const b = X[rs2]; let nv;
        const sa = sx(old, size * 8), sb = sx(b, size * 8), ua = BigInt.asUintN(size * 8, old), ub = BigInt.asUintN(size * 8, b);
        switch (f5) {
          case 1: nv = b; break; case 0: nv = old + b; break; case 4: nv = old ^ b; break;
          case 12: nv = old & b; break; case 8: nv = old | b; break;
          case 16: nv = sa < sb ? old : b; break; case 20: nv = sa > sb ? old : b; break;
          case 24: nv = ua < ub ? old : b; break; case 28: nv = ua > ub ? old : b; break;
          default: throw new Fault(2, BigInt(w));
        }
        this.write(a, size, ux(nv)); this.clearTags(a, size); this.setX(rd, old); break;
      }
      case 0x0f: break; // fence
      case 0x73: { // system
        if (w === 0x73) { this.pc = next; this.syscall(); return; }
        const csr = w >>> 20; let old;
        if (csr === 2) old = this.csr.frm; else if (csr === 1) old = this.csr.fflags;
        else if (csr === 3) old = (this.csr.frm << 5n) | this.csr.fflags;
        else throw new NotModelled(w === 0x00100073 ? 'ebreak' : 'instruction ' + w.toString(16).padStart(8, '0'));
        const src = f3 >= 5 ? BigInt(rs1) : X[rs1];
        let nv = old;
        if ((f3 & 3) === 1) nv = src; else if ((f3 & 3) === 2) nv = old | src; else if ((f3 & 3) === 3) nv = old & ~src;
        if (!((f3 & 3) !== 1 && rs1 === 0)) {
          if (csr === 2) this.csr.frm = nv & 7n; else if (csr === 1) this.csr.fflags = nv & 31n;
          else { this.csr.frm = (nv >> 5n) & 7n; this.csr.fflags = nv & 31n; }
        }
        this.setX(rd, old); break;
      }
      case 0x5b: this.capstone(w, rd, f3, rs1, rs2, f7, immI, immS); break;
      default: throw new Fault(2, BigInt(w));
    }
    this.pc = next;
  }
  /* Capstone's custom opcode 1011011 */
  capstone(w, rd, f3, rs1, rs2, f7, immI, immS) {
    switch (f3) {
      case 2: return this.cincoffset(rd, rs1, BigInt(immI));                    // cincoffsetimm
      case 3: { // ldc: a capability, or the 16 raw bytes when the granule holds none
        const a = this.check(rs1, immI, 16, false, w);
        const c = this.tags.get(a);
        if (c) this.setCap(rd, c.cur, c.base, c.end, c.node);                     // kept even if its lifetime ended
        else if (rd) { this.tag[rd] = false; this.v[rd] = this.read(a, 8); this.hi[rd] = this.read(a + 8, 8); this.cn[rd] = null; }
        return;
      }
      case 4: { // stc
        const a = this.check(rs1, immS, 16, true, w);
        if (this.tag[rs2]) { const c = this.capOf(rs2); this.storeCapWords(a, c); this.tags.set(a, { ...c }); }
        else { this.write(a, 8, this.v[rs2]); this.write(a + 8, 8, rs2 ? this.hi[rs2] : 0n); this.tags.delete(a); }
        return;
      }
      case 0: { // shrinkto: bounds [cursor, cursor + imm)
        if (!this.tag[rs1]) throw new Fault(26, 0n);
        const c = this.capOf(rs1), sz = ux(BigInt(immI));
        if (!(c.cur >= c.base && c.cur <= c.end && sz <= c.end - c.cur)) throw new Fault(26, 0n);
        this.copyReg(rd, rs1); if (rd) { this.cb[rd] = c.cur; this.ce[rd] = c.cur + sz; }
        return;
      }
      case 1: break;
      default: throw new Fault(2, BigInt(w));
    }
    switch (f7) {
      case 0x0a: { // movc: copies the whole register
        if (rs1 === 0) { this.setScalar(rd, 0n); return; }
        if (rs1 !== rd) this.copyReg(rd, rs1);
        return;
      }
      case 0x0c: { // cincoffset
        if (this.tag[rs2]) throw new Fault(24, 0n);
        return this.cincoffset(rd, rs1, this.v[rs2]);
      }
      case 0x05: { // scc: the same capability with a new cursor
        if (this.tag[rs2]) throw new Fault(24, 0n);
        if (!this.tag[rs1]) { this.setScalar(rd, this.v[rs2]); return; }
        const c = this.capOf(rs1), nc = this.v[rs2];
        if (!representable(c.cur, c.base, c.end, nc)) { this.setScalar(rd, nc); return; }
        this.setCap(rd, nc, c.base, c.end, c.node); return;
      }
      case 0x04: { // lcc: read a field of a capability
        if (rs2 === 1 && !this.tag[rs1]) { this.setScalar(rd, 7n); return; }   // type of a non-capability
        if (!this.tag[rs1]) throw new Fault(24, 0n);
        const vals = { 0: 1n, 1: 1n, 2: this.v[rs1], 3: this.cb[rs1], 4: this.ce[rs1], 5: 7n };
        if (!(rs2 in vals)) throw new NotModelled('lcc field ' + rs2);
        this.setScalar(rd, vals[rs2]); return;
      }
      case 0x01: { // shrink rd, rs1 (base), rs2 (end)
        if (!this.tag[rd] || this.tag[rs1] || this.tag[rs2]) throw new Fault(24, 0n);
        const b = this.v[rs1], e = this.v[rs2];
        if (b >= e || b < this.cb[rd] || e > this.ce[rd]) throw new Fault(29, 0n);
        this.cb[rd] = b; this.ce[rd] = e;
        let cur = this.v[rd]; if (cur < b) cur = b; else if (cur > e) cur = e;
        this.v[rd] = cur; return;
      }
      case 0x51: { // derive rd, parent, size: a new capability [cursor, cursor + size) with a child lifetime
        if (!this.tag[rs1] || this.tag[rs2]) throw new Fault(24, 0n);
        const p = this.capOf(rs1), size = this.v[rs2];
        if (!p.node.live) throw new Fault(25, 0n);
        if (!size || !(p.base <= p.cur && p.cur <= p.end && size <= p.end - p.cur)) throw new Fault(29, 0n);
        const base = p.cur, end = base + size;
        const [b2, e2] = decodeBounds(compressBounds(base, end), base);
        if (b2 !== base || e2 !== end) throw new Fault(29, 0n);
        this.setCap(rd, base, base, end, this.newNode(p.node)); return;
      }
      case 0x52: { // revoke rs1: end its lifetime and every lifetime derived from it
        if (rd || rs2) throw new Fault(2, BigInt(w));
        if (!this.tag[rs1]) throw new Fault(24, 0n);
        if (!this.cn[rs1].live) throw new Fault(25, 0n);
        this.kill(this.cn[rs1]); return;
      }
      case 0x54: { // renew rd, rs1: end the lifetime and give the capability a new one
        if (rs2) throw new Fault(2, BigInt(w));
        if (!this.tag[rs1]) throw new Fault(24, 0n);
        const c = this.capOf(rs1);
        if (!c.node.live) throw new Fault(25, 0n);
        const parent = c.node.parent; this.kill(c.node);
        this.setCap(rd, c.cur, c.base, c.end, this.newNode(parent)); return;
      }
      default: throw new Fault(2, BigInt(w));
    }
  }
  cincoffset(rd, rs1, off) {
    if (!this.tag[rs1]) { this.setScalar(rd, this.v[rs1] + off); return; }
    const c = this.capOf(rs1), nc = ux(c.cur + off);
    if (!representable(c.cur, c.base, c.end, nc)) { this.setScalar(rd, nc); return; }
    this.setCap(rd, nc, c.base, c.end, c.node);
  }
  symbolAt(addr) {   // the function containing a link address
    let best = null;
    for (const s of this.symbols || []) { if (s.value <= addr) best = s; else break; }
    return best;
  }
}

function pow2(x) { let p = 1; while (p < x) p *= 2; return p; }
function reprGranule(len) { if (len < 4096) return 1; let m = 0; while (2 ** (m + 1) <= len) m++; return 2 ** (m - 9); }
function reprRound(len) { const g = reprGranule(len || 1); let r = Math.ceil((len || 1) / g) * g; while (r % reprGranule(r)) r = Math.ceil(r / reprGranule(r)) * reprGranule(r); return r; }
function hex(v) { return ux(BigInt(v)).toString(16); }
function hex0x(v) { return '0x' + hex(v); }

/* ---------- a disassembler for the instructions that can be refused, in llvm-objdump's spelling ---------- */
const REG = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7',
  's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6'];
function shex(n) { return (n < 0 ? '-0x' : '0x') + Math.abs(n).toString(16); }
function disasm(w) {
  const op = w & 0x7f, rd = (w >> 7) & 31, f3 = (w >> 12) & 7, rs1 = (w >> 15) & 31, rs2 = (w >> 20) & 31, f7 = w >>> 25;
  const immI = w >> 20, immS = ((w >> 25) << 5) | ((w >> 7) & 31);
  const r = (i) => REG[i];
  if (op === 0x03 && f3 < 7) return `${['lb', 'lh', 'lw', 'ld', 'lbu', 'lhu', 'lwu'][f3]} ${r(rd)}, ${shex(immI)}(${r(rs1)})`;
  if (op === 0x23 && f3 < 4) return `${['sb', 'sh', 'sw', 'sd'][f3]} ${r(rs2)}, ${shex(immS)}(${r(rs1)})`;
  if (op === 0x2f && (f3 === 2 || f3 === 3)) {
    const f5 = w >>> 27, sfx = f3 === 2 ? '.w' : '.d';
    const nm = { 2: 'lr', 3: 'sc', 1: 'amoswap', 0: 'amoadd', 4: 'amoxor', 12: 'amoand', 8: 'amoor', 16: 'amomin', 20: 'amomax', 24: 'amominu', 28: 'amomaxu' }[f5];
    if (nm === 'lr') return `lr${sfx} ${r(rd)}, (${r(rs1)})`;
    if (nm) return `${nm}${sfx} ${r(rd)}, ${r(rs2)}, (${r(rs1)})`;
  }
  if (op === 0x5b) {
    if (f3 === 3) return `ldc ${r(rd)}, ${shex(immI)}(${r(rs1)})`;
    if (f3 === 4) return `stc ${r(rs2)}, ${shex(immS)}(${r(rs1)})`;
    if (f3 === 2) return `cincoffsetimm ${r(rd)}, ${r(rs1)}, ${shex(immI)}`;
    if (f3 === 0) return `shrinkto ${r(rd)}, ${r(rs1)}, ${shex(immI)}`;
    if (f3 === 1) {
      const nm = { 0x0a: 'movc', 0x0c: 'cincoffset', 0x05: 'scc', 0x04: 'lcc', 0x01: 'shrink', 0x51: 'cderive', 0x52: 'crevoke', 0x54: 'crenew' }[f7];
      if (nm === 'movc') return `movc ${r(rd)}, ${r(rs1)}`;
      if (nm === 'lcc') return `lcc ${r(rd)}, ${r(rs1)}, ${shex(rs2)}`;
      if (nm === 'crevoke') return `crevoke ${r(rs1)}`;
      if (nm === 'crenew') return `crenew ${r(rd)}, ${r(rs1)}`;
      if (nm) return `${nm} ${r(rd)}, ${r(rs1)}, ${r(rs2)}`;
    }
  }
  return '.word 0x' + (w >>> 0).toString(16).padStart(8, '0');
}

/* ---------- one run, reported as plain data ---------- */
const CAUSE_KIND = { 24: 'tag', 25: 'lifetime', 28: 'bounds' };
function runImage(bytes, name, args, opts) {
  opts = opts || {};
  const ring = [], keep = opts.ring | 0;
  const m = new Machine({ mutant: opts.mutant, trace: keep ? (mm, w) => { ring.push([mm.pc, w]); if (ring.length > keep) ring.shift(); } : null });
  const argv = ['./' + name + '.dom'].concat(args || []);
  const t0 = Date.now();
  let r;
  try { m.load(bytes, argv, ENV); r = m.run(opts.maxInsns); } catch (e) {
    r = e instanceof NotModelled ? { kind: 'unmodelled', message: e.message } : { kind: 'error', message: String(e && e.message || e) };
  }
  const res = { name, args: args || [], kind: r.kind, status: null, insns: m.insns, ms: Date.now() - t0, maxInsns: opts.maxInsns || MAX_INSNS,
    out: m.out.map((o) => o.text).join(''), stdout: m.out.filter((o) => o.fd !== 'diag').map((o) => o.text).join(''),
    diag: m.out.filter((o) => o.fd === 'diag').map((o) => o.text.replace(/\n$/, '')), message: r.message || null };
  const img = m.image;
  if (img) res.image = { base: hex0x(img.base), entry: hex0x(img.entry), code: hex0x(img.base) + '-' + hex0x(img.textEnd) };
  const where = () => {   // the instruction at pc, by its link address
    const off = N(m.pc) - img.base, link = off + img.linkBase, w = m.fetch(m.pc), sym = m.symbolAt(link);
    return { pc: hex0x(m.pc), offset: hex0x(off), link: hex0x(link), insn: disasm(w),
      symbol: sym ? sym.name : null, symbolOffset: sym ? hex0x(link - sym.value) : null };
  };
  if (r.kind === 'exit') res.status = r.code;
  else if (r.kind === 'fault' && KILLED[r.cause]) {
    // the kernel kills the program with SIGSEGV; the shell reports 128 + 11
    res.status = 139;
    res.cause = r.cause; res.check = CAUSE_KIND[r.cause];
    res.fault = Object.assign(where(), { address: hex0x(r.tval) });
    const comm = argv[0].replace(/^.*\//, '').slice(0, 15);
    // the kernel's line as the course shows it (prefix capstone:); no process id or time stamp: no kernel runs here
    res.faultLine = `capstone: fault cause=${r.cause} pc=${hex0x(m.pc)} address=${hex0x(r.tval)} comm=${comm} ra=${hex0x(m.v[1])} fp=${hex0x(m.v[8])} entry=${hex0x(img.entry)} code=${hex0x(img.base)}-${hex0x(img.textEnd)}`;
    const a = m.access;
    if (a) {
      const i = a.rs1;
      res.fault.access = { kind: a.isStore ? 'store' : 'load', size: a.size, reg: REG[i] };
      res.fault.cap = m.tag[i] ? { tag: true, cursor: hex0x(m.v[i]), base: hex0x(m.cb[i]), end: hex0x(m.ce[i]), length: N(m.ce[i] - m.cb[i]),
        live: !!(m.cn[i] && m.cn[i].live), pastEnd: N(sx(ux(r.tval) + BigInt(a.size) - m.ce[i], 64)), beforeBase: N(sx(m.cb[i] - ux(r.tval), 64)) }
        : { tag: false, value: hex0x(m.v[i]) };
    }
  } else if (r.kind === 'fault') {
    res.kind = 'unmodelled'; res.cause = r.cause;
    res.message = 'cause ' + r.cause;
    if (img) res.fault = where();
  } else if (img && (r.kind === 'unmodelled' || r.kind === 'limit' || r.kind === 'error')) res.at = where();
  if (keep) res.trace = ring.map(([pc, w]) => ({ offset: hex0x(N(pc) - img.base), insn: disasm(w) }));
  return res;
}

/* ---------- the Web Worker entry: {id, name, args, maxInsns?, ring?, mutant?} -> {id, result} or {id, error} ---------- */
if (typeof WorkerGlobalScope !== 'undefined' && global instanceof WorkerGlobalScope) {
  const cache = new Map();
  global.onmessage = async (ev) => {
    const q = ev.data || {};
    try {
      if (!/^[0-9a-z-]+$/.test(q.name || '')) throw new Error('bad image name');
      if (!cache.has(q.name)) {
        const resp = await fetch(q.name + '.dom');
        if (!resp.ok) throw new Error('image ' + q.name + '.dom: HTTP ' + resp.status);
        cache.set(q.name, new Uint8Array(await resp.arrayBuffer()));
      }
      global.postMessage({ id: q.id, result: runImage(cache.get(q.name), q.name, q.args, q) });
    } catch (e) {
      global.postMessage({ id: q.id, error: String(e && e.message || e) });
    }
  };
}

global.CapstoneEmu = { Machine, runImage, disasm, compressBounds, decodeBounds, representable, MAX_INSNS, LINK_ADDRESS };
})(typeof self !== 'undefined' ? self : globalThis);
