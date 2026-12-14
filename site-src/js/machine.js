/* machine.js: the capability machine. A short C-like program runs on three models side by side: plain x86-64 with
   glibc, x86-64 with AddressSanitizer, and Capstone. Everything it shows is the MODEL's; a preset also shows what the
   recorded run did. The engine (window.Machine) is a line-for-line twin of site-src/machine_model.py: the build checks
   the Python twin against the records, and the widget test checks that this file agrees with it on every preset and
   vector. Change a rule in one, change it in the other. */
(function () {
  'use strict';
  var MACHINES = ['x86', 'asan', 'cap'];
  var MAX_SIZE = 128, MAX_LINES = 60, MAX_CALLS = 4;
  var HEAP0 = 0x1000, STACK_TOP = 0x8000, FAKE0 = 0x6000, TAIL = 32, CAP_STACK = 0x1000;
  var ID = '[A-Za-z_]\\w*';
  var CHAR = "'(?:\\\\0|[^'\\\\])'|\\d+";
  var IDX = '-?\\d+|' + ID;
  var INTCAST = '\\(\\s*(?:long|unsigned\\s+long|size_t|uintptr_t|intptr_t|ptrdiff_t)\\s*\\)';
  var PTRCAST = '\\(\\s*(?:char|struct\\s+' + ID + ')\\s*\\*\\s*\\)';
  var TYPE = '(?:(?:char|int|long|size_t|uintptr_t|intptr_t|ptrdiff_t|struct\\s+' + ID + ')\\s*\\**\\s*)';
  var FIELD_W = { char: 1, int: 4, long: 8 };

  function PErr(line, key, arg) { this.line = line; this.key = key; this.arg = arg === undefined ? '' : String(arg); }
  function Stop() {}
  function re(s) { return new RegExp(s); }
  function m_(pat, s) { return re(pat).exec(s); }

  function charVal(s) {
    if (s.charAt(0) === "'") return s === "'\\0'" ? 0 : s.charCodeAt(1);
    var v = parseInt(s, 10);
    if (v > 255) throw new RangeError('char');
    return v;
  }
  function cval(s, n) { try { return charVal(s); } catch (e) { throw new PErr(n, 'char'); } }
  function stripComment(l) {
    var out = '', q = null;
    for (var i = 0; i < l.length; i++) {
      var c = l.charAt(i);
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (l.substr(i, 2) === '//') break;
      out += c;
    }
    return out;
  }
  function sizeOk(v, n) {
    v = parseInt(v, 10);
    if (v < 1 || v > MAX_SIZE) throw new PErr(n, 'size', MAX_SIZE);
    return v;
  }
  function parse(text) {
    var stmts = [], lines = text.split('\n');
    if (lines.length > MAX_LINES) throw new PErr(MAX_LINES + 1, 'too_long', MAX_LINES);
    var depth = 0;
    for (var k = 0; k < lines.length; k++) {
      var n = k + 1;
      var s = stripComment(lines[k]);
      s = s.replace(/\b(?:volatile|const)\b/g, ' ');
      s = s.replace(/\s+/g, ' ').trim();
      s = s.replace(/\s*;\s*$/, '');
      if (!s) continue;
      var st = parseLine(s, n);
      if (st.op === 'call') { depth += 1; if (depth > MAX_CALLS) throw new PErr(n, 'too_deep', MAX_CALLS); }
      else if (st.op === 'ret') { depth -= 1; if (depth < 0) throw new PErr(n, 'no_call'); }
      st.line = n;
      stmts.push(st);
    }
    if (depth > 0) throw new PErr(lines.length, 'open_call');
    return stmts;
  }
  function parseLine(s, n) {
    var m = m_('^struct (' + ID + ') ?\\{(.*)\\}$', s);
    if (m) {
      var fields = [];
      m[2].split(';').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (f) {
        var fm = m_('^(char|int|long) (' + ID + ')(?: ?\\[ ?(\\d+) ?\\])?$', f);
        if (!fm) throw new PErr(n, 'bad_field', f);
        fields.push({ name: fm[2], type: fm[1], count: fm[3] ? sizeOk(fm[3], n) : 1 });
      });
      if (!fields.length) throw new PErr(n, 'bad_field', '');
      return { op: 'struct', name: m[1], fields: fields };
    }
    m = m_('^call (' + ID + ') ?\\{$', s);
    if (m) return { op: 'call', name: m[1] };
    if (s === '}') return { op: 'ret' };
    m = m_('^char (' + ID + ') ?\\[ ?(\\d+) ?\\]$', s);
    if (m) return { op: 'local', name: m[1], size: sizeOk(m[2], n) };
    m = m_('^for ?\\( ?(?:(?:int|size_t) )?(' + ID + ') ?= ?(\\d+) ?; ?\\1 ?< ?(\\d+) ?; ?\\1 ?\\+\\+ ?\\) ?(' + ID +
      ') ?\\[ ?\\1 ?\\] ?= ?(' + CHAR + ')$', s);
    if (m) {
      var lo = parseInt(m[2], 10), hi = parseInt(m[3], 10);
      if (hi - lo > 4 * MAX_SIZE || hi < lo) throw new PErr(n, 'loop');
      return { op: 'fill', ptr: m[4], lo: lo, hi: hi, val: cval(m[5], n) };
    }
    m = m_('^strcpy ?\\( ?(' + ID + ')(?: ?-> ?(' + ID + '))? ?, ?"([^"\\\\]*)" ?\\)$', s);
    if (m) {
      if (m[3].length > 64) throw new PErr(n, 'string');
      return { op: 'strcpy', ptr: m[1], field: m[2] || null, text: m[3] };
    }
    m = m_('^free ?\\( ?(' + ID + ') ?\\)$', s);
    if (m) return { op: 'free', ptr: m[1] };
    m = m_('^print ?\\( ?(' + ID + ')(?: ?-> ?(' + ID + ')| ?\\[ ?(' + IDX + ') ?\\])? ?\\)$', s);
    if (m) return { op: 'print', ptr: m[1], field: m[2] || null, idx: m[3] === undefined ? null : m[3] };
    m = m_('^(' + ID + ') ?\\[ ?(' + IDX + ') ?\\] ?= ?(' + CHAR + ')$', s);
    if (m) return { op: 'store', ptr: m[1], idx: m[2], val: cval(m[3], n) };
    m = m_('^(' + ID + ') ?-> ?(' + ID + ') ?= ?(-?\\d+|' + CHAR + ')$', s);
    if (m) return { op: 'fstore', ptr: m[1], field: m[2], val: /^-?\d+$/.test(m[3]) ? parseInt(m[3], 10) : cval(m[3], n) };
    m = m_('^' + TYPE + '?(' + ID + ') ?= ?(.+)$', s);
    if (m) return parseRhs(m[1], m[2], n);
    throw new PErr(n, 'syntax');
  }
  function parseRhs(dst, r, n) {
    var m = m_('^malloc ?\\( ?(\\d+) ?\\)$', r);
    if (m) return { op: 'malloc', dst: dst, size: sizeOk(m[1], n), struct: null };
    m = m_('^malloc ?\\( ?sizeof ?\\(? ?struct (' + ID + ') ?\\)? ?\\)$', r);
    if (m) return { op: 'malloc', dst: dst, size: null, struct: m[1] };
    m = m_('^' + INTCAST + ' ?(' + ID + ')$', r);
    if (m) return { op: 'toint', dst: dst, src: m[1] };
    m = m_('^' + PTRCAST + ' ?(' + ID + ')$', r);
    if (m) return { op: 'toptr', dst: dst, src: m[1] };
    m = m_('^(?:' + INTCAST + ' ?)?\\(? ?(' + ID + ') ?([+-]) ?(' + ID + '|\\d+) ?\\)?$', r);
    if (m) return { op: 'arith', dst: dst, a: m[1], sign: m[2], b: m[3] };
    m = m_('^(' + ID + ') ?-> ?(' + ID + ')$', r);
    if (m) return { op: 'fload', dst: dst, ptr: m[1], field: m[2] };
    m = m_('^(' + ID + ') ?\\[ ?(' + IDX + ') ?\\]$', r);
    if (m) return { op: 'load', dst: dst, ptr: m[1], idx: m[2] };
    m = m_('^(' + ID + ')$', r);
    if (m) return { op: 'copy', dst: dst, src: m[1] };
    m = m_('^(-?\\d+)$', r);
    if (m) return { op: 'int', dst: dst, v: parseInt(m[1], 10) };
    throw new PErr(n, 'syntax');
  }
  function r16(n) { return Math.floor((n + 15) / 16) * 16; }
  function r32(n) { return Math.floor((n + 31) / 32) * 32; }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function copyPtr(v) { var q = clone(v); return q; }

  function Mach(kind, shrink) {
    this.kind = kind; this.shrink = shrink;
    this.mem = {}; this.segs = []; this.objs = []; this.vars = {}; this.frames = []; this.framesAll = [];
    this.status = null; this.prints = []; this.effects = [];
    this.heapTop = HEAP0 + (kind === 'x86' ? 8 : 0);
    this.freelist = []; this.minSp = STACK_TOP; this.fakeTop = FAKE0; this.stackUsed = false;
    this.access = []; this.ptrs = [];
  }
  var P = Mach.prototype;
  P.segAt = function (a) {
    for (var i = this.segs.length - 1; i >= 0; i--) { var s = this.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  };
  P.addSeg = function (lo, hi, kind, obj, frame) {
    if (hi > lo) this.segs.push({ lo: lo, hi: hi, kind: kind, obj: obj === undefined ? null : obj, frame: frame === undefined ? null : frame });
  };
  P.newObj = function (name, lo, size, where, fields, frame) {
    var o = { id: this.objs.length, name: name, lo: lo, hi: lo + size, where: where, state: 'live', fields: fields,
      frame: frame === undefined ? null : frame, tc: false, key: false, hdr_bad: false };
    this.objs.push(o);
    return o;
  };
  P.inModel = function (a) { return this.segAt(a) !== null; };
  P.malloc = function (name, size, fields) {
    var k = this.kind, i, old, o, lo;
    if (k === 'x86') {
      var usable = Math.max(24, r16(size + 8) - 8);
      for (i = this.freelist.length - 1; i >= 0; i--) {
        old = this.objs[this.freelist[i]];
        if (old.usable === usable) {
          this.freelist.splice(i, 1);
          old.tc = false;
          o = this.newObj(name, old.lo, size, 'heap', fields);
          o.usable = usable;
          this.addSeg(o.lo, o.hi, 'obj', o.id);
          this.addSeg(o.hi, o.lo + usable, 'spare', o.id);
          return o;
        }
      }
      var hdr = this.heapTop;
      o = this.newObj(name, hdr + 8, size, 'heap', fields);
      o.usable = usable;
      this.addSeg(hdr, hdr + 8, 'hdr', o.id);
      this.addSeg(o.lo, o.hi, 'obj', o.id);
      this.addSeg(o.hi, o.lo + usable, 'spare', o.id);
      this.heapTop = o.lo + usable;
      return o;
    }
    if (k === 'asan') {
      lo = this.heapTop + 16;
      o = this.newObj(name, lo, size, 'heap', fields);
      this.addSeg(this.heapTop, lo, 'rz', o.id);
      this.addSeg(lo, lo + size, 'obj', o.id);
      this.addSeg(lo + size, lo + r16(size), 'rz', o.id);
      this.heapTop = lo + r16(size);
      return o;
    }
    for (i = this.freelist.length - 1; i >= 0; i--) {
      old = this.objs[this.freelist[i]];
      if (r16(old.hi - old.lo) === r16(size)) {
        this.freelist.splice(i, 1);
        o = this.newObj(name, old.lo, size, 'heap', fields);
        this.addSeg(o.lo, o.hi, 'obj', o.id);
        this.addSeg(o.hi, o.lo + r16(size), 'spare', o.id);
        return o;
      }
    }
    lo = this.heapTop + 16;
    o = this.newObj(name, lo, size, 'heap', fields);
    this.addSeg(this.heapTop, lo, 'hdr', o.id);
    this.addSeg(lo, lo + size, 'obj', o.id);
    this.addSeg(lo + size, lo + r16(size), 'spare', o.id);
    this.heapTop = lo + r16(size);
    return o;
  };
  P.heapTail = function () { return [this.heapTop, this.heapTop + TAIL]; };
  P.curFrame = function () { if (!this.frames.length) this.pushFrame('main'); return this.frames[this.frames.length - 1]; };
  P.pushFrame = function (name) {
    if (name !== 'main' && !this.frames.length) this.pushFrame('main');
    this.stackUsed = true;
    var uid = this.framesAll.length, f;
    if (this.kind === 'asan') {
      f = { name: name, lo: this.fakeTop, hi: this.fakeTop + 32, dead: false, objs: [], uid: uid };
      this.addSeg(f.lo, f.hi, 'rz', null, uid);
      this.fakeTop = f.hi;
    } else {
      var top = this.frames.length ? this.frames[this.frames.length - 1].sp : STACK_TOP;
      f = { name: name, top: top, sp: top - 16, dead: false, objs: [], uid: uid };
      this.addSeg(top - 16, top, 'frame', null, uid);
      this.minSp = Math.min(this.minSp, top - 16);
    }
    this.framesAll.push(f);
    this.frames.push(f);
    return f;
  };
  P.local = function (name, size) {
    var f = this.curFrame(), fid = f.uid, lo, o;
    if (this.kind === 'asan') {
      lo = this.fakeTop;
      o = this.newObj(name, lo, size, 'stack', [], fid);
      this.addSeg(lo, lo + size, 'obj', o.id, fid);
      var slot = r32(size + 16);
      this.addSeg(lo + size, lo + slot, 'rz', o.id, fid);
      this.fakeTop = lo + slot;
      f.hi = this.fakeTop;
    } else if (this.kind === 'cap') {
      lo = f.sp - r16(size);
      o = this.newObj(name, lo, size, 'stack', [], fid);
      this.addSeg(lo, lo + r16(size), 'frame', null, fid);
      this.addSeg(lo, lo + size, 'obj', o.id, fid);
      f.sp = lo;
    } else {
      lo = f.sp - r16(size);
      o = this.newObj(name, lo, size, 'stack', [], fid);
      this.addSeg(lo - 16, lo + r16(size), 'frame', null, fid);
      this.addSeg(lo, lo + size, 'obj', o.id, fid);
      f.sp = lo - 16;
    }
    if (this.kind !== 'asan') this.minSp = Math.min(this.minSp, f.sp);
    f.objs.push(o.id);
    return o;
  };
  P.popFrame = function () {
    var f = this.frames.pop(), self = this;
    f.dead = true;
    f.objs.forEach(function (i) { self.objs[i].state = 'dead'; });
    return f;
  };
  P.ptrTo = function (o, field) {
    var v = { t: 'ptr', a: o.lo, obj: o.id, field: field || null };
    if (this.kind === 'cap') {
      if (o.where === 'stack' && !this.shrink) v.cap = { base: STACK_TOP - CAP_STACK, end: STACK_TOP, tag: true, life: null };
      else v.cap = { base: o.lo, end: o.hi, tag: true, life: o.where === 'heap' ? o.id : null };
    }
    return v;
  };
  P.check = function (p, a, line) {
    var k = this.kind;
    if (k === 'cap') {
      var c = p.cap;
      if (!c.tag) this.stop('cause', 24, line);
      if (c.life !== null && this.objs[c.life].state === 'freed') this.stop('cause', 25, line);
      if (!(c.base <= a && a < c.end)) this.stop('cause', 28, line);
      if (!this.inModel(a)) this.stop('unknown', 'outside', line);
      return;
    }
    var s = this.segAt(a), t = this.heapTail();
    if (s === null) {
      if (k === 'asan' && t[0] <= a && a < t[1]) this.stop('asan', 'heap-buffer-overflow', line);
      if (!(k === 'x86' && t[0] <= a && a < t[1])) this.stop('unknown', 'outside', line);
      return;
    }
    if (k === 'x86') return;
    var o = s.obj !== null ? this.objs[s.obj] : null;
    if (s.kind === 'obj') {
      if (o.state === 'freed') this.stop('asan', 'heap-use-after-free', line);
      if (o.state === 'dead') this.stop('asan', 'stack-use-after-return', line);
      return;
    }
    if (s.frame !== null) this.stop('asan', this.framesAll[s.frame].dead ? 'stack-use-after-return' : 'stack-buffer-overflow', line);
    this.stop('asan', 'heap-buffer-overflow', line);
  };
  P.stop = function (kind, code, line) { this.status = { kind: kind, code: code, line: line }; throw new Stop(); };
  P.effect = function (p, a, line, write) {
    if (write === undefined) write = true;
    var s = this.segAt(a), own = p.obj !== null && p.obj !== undefined ? this.objs[p.obj] : null, code, obj, off;
    if (s === null) { code = 'tail'; obj = null; off = null; }
    else if (s.kind === 'obj') {
      var o = this.objs[s.obj];
      off = a - o.lo;
      if (o.state === 'freed') { code = 'freed'; obj = o.id; }
      else if (o.state === 'dead') { code = 'dead'; obj = o.id; }
      else if (own === null || o.id !== own.id) { code = 'other'; obj = o.id; }
      else if (p.field && !fieldHas(o, p.field, off)) { code = 'field'; obj = o.id; }
      else return;
    } else {
      code = { spare: 'spare', hdr: 'meta', rz: 'meta', frame: 'frame' }[s.kind];
      obj = s.obj; off = null;
      if (code === 'spare') off = a - this.objs[obj].lo;
      if (code === 'meta' && obj !== null && write) this.objs[obj].hdr_bad = true;
    }
    if (!write) code = 'rd_' + code;
    else if (s !== null && s.kind === 'obj' && this.kind === 'x86') {
      var b = this.objs[s.obj];
      if (b.tc && 8 <= a - b.lo && a - b.lo < 16) b.key = false;
    }
    var name = obj !== null ? this.objs[obj].name : null;
    var e = this.effects.length ? this.effects[this.effects.length - 1] : null;
    if (e && e.line === line && e.code === code && e.obj === name) { e.n += 1; return; }
    this.effects.push({ line: line, code: code, obj: name, off: off, n: 1 });
  };
  P.store = function (p, a, val, line) {
    this.access.push({ addr: a, write: true, ok: false });
    this.check(p, a, line);
    this.access[this.access.length - 1].ok = true;
    this.effect(p, a, line);
    this.mem[a] = val;
  };
  P.load = function (p, a, line) {
    this.access.push({ addr: a, write: false, ok: false });
    this.check(p, a, line);
    this.access[this.access.length - 1].ok = true;
    this.effect(p, a, line, false);
    var v = this.mem[a];
    return v === undefined ? null : v;
  };
  P.free = function (p, line) {
    var k = this.kind;
    if (k === 'cap') this.load(p, p.a, line);
    var s = this.segAt(p.a);
    var o = s && s.kind === 'obj' ? this.objs[s.obj] : null;
    if (o === null || o.where !== 'heap' || o.lo !== p.a) this.stop('unknown', 'free', line);
    if (k === 'asan') {
      if (o.state === 'freed') this.stop('asan', 'attempting double-free', line);
      o.state = 'freed';
      return;
    }
    if (k === 'x86') {
      if (o.state === 'freed') {
        if (o.tc && o.key) this.stop('libc', 'free(): double free detected in tcache 2', line);
        this.stop('unknown', 'free', line);
      }
      if (o.hdr_bad) this.stop('libc', 'heap', line);
      if (p.obj !== null && p.obj !== undefined && p.obj !== o.id) this.effects.push({ line: line, code: 'freed_other', obj: o.name, off: null, n: 1 });
      o.state = 'freed'; o.tc = true; o.key = true;
      for (var i = 0; i < 16; i++) this.mem[o.lo + i] = null;
      this.freelist.push(o.id);
      return;
    }
    o.state = 'freed';
    this.freelist.push(o.id);
  };
  P.snapshot = function () {
    return clone({ segs: this.segs, objs: this.objs, mem: this.mem, vars: this.vars, status: this.status, access: this.access,
      ptrs: this.ptrs, heap_top: this.heapTop, min_sp: this.minSp, fake_top: this.fakeTop, stack_used: this.stackUsed,
      frames: this.framesAll });
  };

  function fieldHas(o, field, off) {
    for (var i = 0; i < o.fields.length; i++) {
      var f = o.fields[i];
      if (f.name === field) return f.off <= off && off < f.off + f.size;
    }
    return true;
  }
  function layout(fields) {
    var out = [], off = 0, al = 1;
    fields.forEach(function (f) {
      var w = FIELD_W[f.type];
      off = Math.floor((off + w - 1) / w) * w;
      out.push({ name: f.name, type: f.type, off: off, size: w * f.count, count: f.count });
      off += w * f.count;
      al = Math.max(al, w);
    });
    return [out, Math.floor((off + al - 1) / al) * al];
  }
  function run(text, shrink) {
    if (shrink === undefined) shrink = true;
    var stmts;
    try { stmts = parse(text); } catch (e) {
      if (e instanceof PErr) return { error: { line: e.line, key: e.key, arg: e.arg } };
      throw e;
    }
    var ms = {}, structs = {}, steps = [], err = null;
    MACHINES.forEach(function (k) { ms[k] = new Mach(k, shrink); });
    for (var i = 0; i < stmts.length && !err; i++) {
      var st = stmts[i], snap = {};
      for (var j = 0; j < MACHINES.length; j++) {
        var k = MACHINES[j], m = ms[k];
        m.access = []; m.ptrs = [];
        if (m.status === null) {
          try { execStmt(m, st, structs); } catch (e) {
            if (e instanceof PErr) { err = { line: e.line, key: e.key, arg: e.arg }; break; }
            if (!(e instanceof Stop)) throw e;
          }
        }
        snap[k] = m.snapshot();
      }
      if (!err) steps.push({ line: st.line, op: st.op, machines: snap });
    }
    if (err) return { error: err };
    var result = {};
    MACHINES.forEach(function (k) { result[k] = summary(ms[k]); });
    return { steps: steps, result: result, stmts: stmts };
  }
  function summary(m) {
    var st = m.status, verdict;
    if (st) verdict = st.kind === 'unknown' ? 'unknown' : 'stopped';
    else verdict = m.effects.length ? 'missed' : 'clean';
    var vars = {};
    Object.keys(m.vars).sort().forEach(function (k) { var v = m.vars[k]; vars[k] = v.t === 'ptr' ? v.a : v.v; });
    return { verdict: verdict, status: clone(st), prints: clone(m.prints), effects: clone(m.effects), vars: vars };
  }
  function getVar(m, name, line, want) {
    if (!Object.prototype.hasOwnProperty.call(m.vars, name)) throw new PErr(line, 'unknown_var', name);
    var v = m.vars[name];
    if (want && v.t !== want) throw new PErr(line, 'not_' + want, name);
    return v;
  }
  function idxVal(m, s, line) {
    if (/^-?\d+$/.test(s)) return parseInt(s, 10);
    var v = getVar(m, s, line, 'int');
    if (v.v === null) throw new PErr(line, 'unknown_value', s);
    return v.v;
  }
  function offset(p, d) { var q = copyPtr(p); q.a = p.a + d; return q; }
  function fieldPtr(m, p, fname, line) {
    var o = p.obj !== null && p.obj !== undefined ? m.objs[p.obj] : null;
    if (o === null || !o.fields.length) throw new PErr(line, 'no_fields', fname);
    for (var i = 0; i < o.fields.length; i++) {
      var f = o.fields[i];
      if (f.name === fname) { var q = offset(p, f.off); q.field = fname; return [q, f]; }
    }
    throw new PErr(line, 'no_field', fname);
  }
  function fmtInt(v) { return v === null || v === undefined ? '?' : String(v); }
  function fmtChar(b) {
    if (b === null || b === undefined) return '?';
    return b >= 32 && b < 127 ? String.fromCharCode(b) : '\\x' + (b < 16 ? '0' : '') + b.toString(16);
  }
  function readInt(m, q, f, line) {
    var v = BigInt(0);
    for (var i = 0; i < f.size; i++) {
      var b = m.load(q, q.a + i, line);
      if (b === null) return null;
      v = v | (BigInt(b) << BigInt(8 * i));
    }
    return BigInt.asIntN(8 * f.size, v);
  }
  function readStr(m, p, line) {
    var out = '';
    for (var i = 0; i < 64; i++) {
      var b = m.load(p, p.a + i, line);
      if (b === 0) return out;
      out += fmtChar(b);
    }
    return out;
  }
  function execStmt(m, st, structs) {
    var op = st.op, line = st.line, p, q, f, v, a, b, i, r;
    if (op === 'struct') { structs[st.name] = layout(st.fields); return; }
    if (op === 'call') { m.pushFrame(st.name); return; }
    if (op === 'ret') {
      var fr = m.popFrame();
      fr.objs.forEach(function (id) { delete m.vars[m.objs[id].name]; });
      return;
    }
    if (op === 'local') { m.vars[st.name] = m.ptrTo(m.local(st.name, st.size)); return; }
    if (op === 'malloc') {
      var fields = [], size = st.size;
      if (st.struct) {
        if (!Object.prototype.hasOwnProperty.call(structs, st.struct)) throw new PErr(line, 'no_struct', st.struct);
        fields = structs[st.struct][0]; size = structs[st.struct][1];
      }
      m.vars[st.dst] = m.ptrTo(m.malloc(st.dst, size, fields));
      return;
    }
    if (op === 'copy') { m.vars[st.dst] = clone(getVar(m, st.src, line)); return; }
    if (op === 'int') { m.vars[st.dst] = { t: 'int', v: st.v, prov: null }; return; }
    if (op === 'toint') {
      v = getVar(m, st.src, line);
      m.vars[st.dst] = v.t === 'ptr' ? { t: 'int', v: v.a, prov: v.obj === undefined ? null : v.obj } : clone(v);
      return;
    }
    if (op === 'toptr') {
      v = getVar(m, st.src, line);
      if (v.t === 'ptr') { m.vars[st.dst] = clone(v); return; }
      if (v.v === null) throw new PErr(line, 'unknown_value', st.src);
      q = { t: 'ptr', a: v.v, obj: v.prov === undefined ? null : v.prov, field: null };
      if (m.kind === 'cap') q.cap = { base: 0, end: 0, tag: false, life: null };
      m.vars[st.dst] = q;
      return;
    }
    if (op === 'arith') {
      a = getVar(m, st.a, line);
      b = /^\d+$/.test(st.b) ? { t: 'int', v: parseInt(st.b, 10), prov: null } : getVar(m, st.b, line);
      var sgn = st.sign === '+' ? 1 : -1;
      if (a.t === 'ptr' && b.t === 'ptr') {
        if (sgn > 0) throw new PErr(line, 'ptr_plus_ptr');
        m.vars[st.dst] = { t: 'int', v: a.a - b.a, prov: null };
      } else if (a.t === 'ptr') {
        if (b.v === null) throw new PErr(line, 'unknown_value', st.b);
        m.vars[st.dst] = offset(a, sgn * b.v);
      } else if (b.t === 'ptr') {
        throw new PErr(line, 'int_minus_ptr');
      } else {
        if (a.v === null || b.v === null) throw new PErr(line, 'unknown_value', st.a);
        m.vars[st.dst] = { t: 'int', v: a.v + sgn * b.v, prov: a.prov === undefined ? null : a.prov };
      }
      return;
    }
    if (op === 'store' || op === 'load') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      a = p.a + idxVal(m, st.idx, line);
      if (op === 'store') m.store(p, a, st.val, line);
      else m.vars[st.dst] = { t: 'int', v: m.load(p, a, line), prov: null, ch: true };
      return;
    }
    if (op === 'fill') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      for (i = st.lo; i < st.hi; i++) m.store(p, p.a + i, st.val, line);
      return;
    }
    if (op === 'strcpy') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      if (st.field) p = fieldPtr(m, p, st.field, line)[0];
      var data = [];
      for (i = 0; i < st.text.length; i++) data.push(st.text.charCodeAt(i));
      data.push(0);
      for (i = 0; i < data.length; i++) m.store(p, p.a + i, data[i], line);
      return;
    }
    if (op === 'fstore') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      r = fieldPtr(m, p, st.field, line); q = r[0]; f = r[1];
      if (f.type === 'char' && f.count > 1) throw new PErr(line, 'array_field', st.field);
      var big = BigInt.asUintN(8 * f.size, BigInt(st.val));
      for (i = 0; i < f.size; i++) m.store(q, q.a + i, Number((big >> BigInt(8 * i)) & BigInt(255)), line);
      return;
    }
    if (op === 'fload') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      r = fieldPtr(m, p, st.field, line); q = r[0]; f = r[1];
      if (f.type === 'char' && f.count > 1) { m.vars[st.dst] = q; return; }
      var iv = readInt(m, q, f, line);
      m.vars[st.dst] = { t: 'int', v: iv === null ? null : Number(iv), prov: null };
      return;
    }
    if (op === 'free') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      m.free(p, line);
      return;
    }
    if (op === 'print') {
      v = getVar(m, st.ptr, line);
      var text;
      if (st.field) {
        if (v.t !== 'ptr') throw new PErr(line, 'not_ptr', st.ptr);
        m.ptrs.push(st.ptr);
        r = fieldPtr(m, v, st.field, line); q = r[0]; f = r[1];
        text = f.type === 'char' && f.count > 1 ? readStr(m, q, line) : fmtInt(readInt(m, q, f, line));
      } else if (st.idx !== null) {
        if (v.t !== 'ptr') throw new PErr(line, 'not_ptr', st.ptr);
        m.ptrs.push(st.ptr);
        text = fmtChar(m.load(v, v.a + idxVal(m, st.idx, line), line));
      } else if (v.t === 'ptr') {
        m.ptrs.push(st.ptr);
        text = readStr(m, v, line);
      } else {
        text = v.ch ? fmtChar(v.v) : fmtInt(v.v);
      }
      m.prints.push({ line: line, text: text });
      return;
    }
    throw new PErr(line, 'syntax');
  }
  /* what the parity test compares with machine_model.signature */
  function signature(res) {
    if (res.error) return { error: res.error };
    return { result: res.result, steps: res.steps.map(function (s) {
      var mm = {};
      MACHINES.forEach(function (k) { mm[k] = { status: s.machines[k].status, access: s.machines[k].access }; });
      return { line: s.line, m: mm };
    }) };
  }

  window.Machine = { run: run, parse: parse, signature: signature, MACHINES: MACHINES,
    consts: { HEAP0: HEAP0, STACK_TOP: STACK_TOP, FAKE0: FAKE0, TAIL: TAIL } };
})();

/* the widget: pick or write a program, step through it, compare the three machines */
(function () {
  'use strict';
  var W = window.W, M = window.Machine, C = M.consts;
  var CW = 15, CH = 28, GAP = 30, LBL = 44;
  var LANE = { x86: 'm_x86', asan: 'm_asan', cap: 'm_cap' };
  var MATRIX_COL = { x86: 0, asan: 1, cap: 2 };

  function hx(n) { return '0x' + n.toString(16); }
  function segAt(sn, a) {
    for (var i = sn.segs.length - 1; i >= 0; i--) { var s = sn.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  }
  function objAt(sn, a) { var s = segAt(sn, a); return s && s.kind === 'obj' ? sn.objs[s.obj] : null; }
  function fieldName(o, off) {
    for (var i = 0; i < (o.fields || []).length; i++) { var f = o.fields[i]; if (off >= f.off && off < f.off + f.size) return f; }
    return null;
  }
  function place(o, off) {
    var f = fieldName(o, off);
    if (f) return o.name + '->' + f.name + (f.size > 1 && off !== f.off ? '[' + (off - f.off) + ']' : '');
    return o.name + '[' + off + ']';
  }
  /* where an address is, in words: b[0], freed a[16], a redzone, frame memory */
  function where(sn, kind, a) {
    var s = segAt(sn, a);
    if (!s) {
      if (a >= sn.heap_top && a < sn.heap_top + C.TAIL) return W.t(kind === 'asan' ? 'mc_w_rz' : 'mc_w_tail');
      return W.t('mc_w_outside');
    }
    if (s.kind === 'obj') {
      var o = sn.objs[s.obj], p = place(o, a - o.lo);
      return o.state === 'freed' ? W.t('mc_w_freed', { p: p }) : o.state === 'dead' ? W.t('mc_w_dead', { p: p }) : p;
    }
    return W.t('mc_w_' + (s.kind === 'hdr' ? 'hdr_' + kind : s.kind));
  }
  function fmtVal(sn, kind, v) {
    if (!v) return '';
    if (v.t === 'int') return v.v === null ? '?' : v.ch && v.v >= 32 && v.v < 127 ? "'" + String.fromCharCode(v.v) + "'" : String(v.v);
    return hx(v.a) + ' → ' + where(sn, kind, v.a);
  }
  function capText(sn, v) {
    var c = v.cap;
    if (!c.tag) return W.t('mc_cap_untagged', { a: hx(v.a) });
    var life = c.life === null ? W.t('mc_life_stack') : sn.objs[c.life].state === 'freed' ? W.t('mc_life_ended', { o: sn.objs[c.life].name })
      : W.t('mc_life_live', { o: sn.objs[c.life].name });
    return W.t('mc_cap', { a: hx(v.a), lo: hx(c.base), hi: hx(c.end), life: life });
  }
  function effectText(e, sn) {
    var o = e.obj, n = e.n;
    var at = o !== null && e.off !== null ? (function () {
      var ob = null;
      for (var i = sn.objs.length - 1; i >= 0; i--) if (sn.objs[i].name === o) { ob = sn.objs[i]; break; }
      return ob ? place(ob, e.off) : o + '[' + e.off + ']';
    })() : o;
    return W.t('mc_e_' + e.code, { at: at, o: o, n: n });
  }
  function stopText(st, legal) {
    if (st.kind === 'cause') return W.t(legal ? 'mc_s_refused' : 'mc_s_cause', { c: st.code, line: st.line });
    if (st.kind === 'asan') return W.t('mc_s_asan', { r: st.code, line: st.line });
    if (st.kind === 'libc') return st.code === 'heap' ? W.t('mc_s_libc_heap', { line: st.line }) : W.t('mc_s_libc', { m: st.code, line: st.line });
    return W.t('mc_s_unknown_' + st.code, { line: st.line });
  }
  function verdictTag(r, legal, final) {
    if (r.verdict === 'stopped') return ['caught', stopText(r.status, legal)];
    if (r.verdict === 'unknown') return ['limit', stopText(r.status)];
    if (!final || r.verdict === 'running') return ['plain', W.t('mc_running')];
    return r.verdict === 'missed' ? ['missed', W.t('mc_v_missed')] : ['done', W.t(legal ? 'mc_v_legal' : 'mc_v_clean')];
  }

  /* one machine's memory at one step: the heap and the stack, a byte per cell */
  function strip(sn, kind, step, ptrName) {
    var regs = [];
    var heap = sn.segs.filter(function (s) { return s.lo < C.FAKE0; });
    if (heap.length) regs.push({ name: 'heap', lo: Math.min.apply(null, heap.map(function (s) { return s.lo; })), hi: sn.heap_top + C.TAIL });
    if (sn.stack_used) regs.push(kind === 'asan' ? { name: 'stack', lo: C.FAKE0, hi: sn.fake_top } : { name: 'stack', lo: sn.min_sp, hi: C.STACK_TOP });
    var x = 6, cols = {};
    regs.forEach(function (r, i) { r.x = x + LBL; x = r.x + (r.hi - r.lo) * CW + GAP; });
    var Wd = Math.max(x - GAP + 8, 200), top = 30, H = top + CH + 58;
    var s = W.svg('svg', { class: 'mem-svg mc-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
      'aria-label': W.t('mc_strip_aria', { m: W.t(LANE[kind]) }) });
    var hid = W.nextId('mch');
    s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      [W.svg('rect', { width: 2.5, height: 6, fill: 'var(--hatch)' })])]));
    function xOf(a) {
      for (var i = 0; i < regs.length; i++) if (a >= regs[i].lo && a <= regs[i].hi) return regs[i].x + (a - regs[i].lo) * CW;
      return null;
    }
    var acc = {};
    (sn.access || []).forEach(function (a) { acc[a.addr] = a.ok ? (acc[a.addr] === 'bad' ? 'bad' : 'ok') : 'bad'; });
    regs.forEach(function (r) {
      s.appendChild(W.svg('text', { class: 'lbl', x: r.x - 6, y: top + CH / 2 + 4, 'text-anchor': 'end', style: 'font-size:10.5px', text: W.t('mc_' + r.name) }));
      var runs = [], cur = null;
      for (var a = r.lo; a < r.hi; a++) {
        var sg = segAt(sn, a), cx = r.x + (a - r.lo) * CW;
        var k = !sg ? 'tail' : sg.kind, o = sg && sg.kind === 'obj' ? sn.objs[sg.obj] : null;
        var cls = 'cell', hatch = false;
        if (k === 'obj') { if (o.state === 'freed') hatch = true; if (o.state === 'dead') cls += ' mc-dead'; }
        else if (k === 'rz' || (k === 'tail' && kind === 'asan')) cls += ' mc-rz';
        else if (k === 'hdr' || k === 'frame') cls += ' other';
        else cls += ' outside';
        s.appendChild(W.svg('rect', { class: cls, x: cx + 1, y: top, width: CW - 2, height: CH, rx: 3 }));
        if (hatch) s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: cx + 1, y: top, width: CW - 2, height: CH, rx: 3 }));
        if (acc[a]) s.appendChild(W.svg('rect', { class: 'mc-acc ' + acc[a], x: cx + 1, y: top, width: CW - 2, height: CH, rx: 3 }));
        var v = sn.mem[a];
        if (v !== undefined && acc[a] !== 'bad') {
          var ch = v === null ? '·' : v === 0 ? '∅' : v >= 32 && v < 127 ? String.fromCharCode(v) : '·';
          s.appendChild(W.svg('text', { class: 'cell-txt', x: cx + CW / 2, y: top + CH / 2, style: 'font-size:10.5px', text: ch }));
        }
        if (acc[a] === 'bad') s.appendChild(W.svg('path', { d: 'M' + (cx + 3.5) + ' ' + (top + 8) + 'l8 12m0 -12l-8 12', stroke: 'var(--refuse)', 'stroke-width': 2 }));
        /* a run: consecutive bytes with one label */
        var key, label;
        if (k === 'obj') {
          var f = fieldName(o, a - o.lo);
          key = 'o' + o.id + (f ? f.name : '');
          label = (f ? o.name + '->' + f.name : o.name) + (o.state === 'freed' ? ' ✝' : o.state === 'dead' ? ' ↩' : '');
        } else {
          key = k + (sg ? sg.lo : '');
          label = W.t('mc_l_' + (k === 'hdr' ? 'hdr_' + kind : k === 'tail' && kind === 'asan' ? 'rz' : k));
        }
        if (cur && cur.key === key) cur.hi = a + 1;
        else { cur = { key: key, lo: a, hi: a + 1, label: label, obj: k === 'obj' }; runs.push(cur); }
      }
      var row = 0, lastEnd = -1e9;
      runs.forEach(function (u) {
        var x0 = r.x + (u.lo - r.lo) * CW, x1 = r.x + (u.hi - r.lo) * CW, w = x1 - x0;
        if (!u.obj && w < 3 * CW) return;
        var tw = u.label.length * 6.2;
        row = x0 + w / 2 - tw / 2 < lastEnd + 4 ? 1 - row : 0;
        if (row === 0) lastEnd = x0 + w / 2 + tw / 2;
        s.appendChild(W.svg('line', { x1: x0 + 2, x2: x1 - 2, y1: top + CH + 4, y2: top + CH + 4, stroke: u.obj ? 'var(--ink-2)' : 'var(--muted)', 'stroke-width': u.obj ? 1.5 : 1 }));
        s.appendChild(W.svg('text', { class: u.obj ? 'lbl' : 'addr', x: x0 + w / 2, y: top + CH + 17 + row * 13, 'text-anchor': 'middle', style: 'font-size:10.5px', text: u.label }));
      });
      var lastX = -1e9;
      runs.filter(function (u) { return u.obj; }).forEach(function (u) {
        var x0 = r.x + (u.lo - r.lo) * CW;
        if (x0 - lastX < 52) return;
        lastX = x0;
        s.appendChild(W.svg('text', { class: 'addr', x: x0, y: H - 4, style: 'font-size:9.5px', text: hx(u.lo) }));
      });
    });
    /* the capability (Capstone) or the address (x86-64) of the pointer this step used */
    var pv = ptrName ? sn.vars[ptrName] : null;
    if (pv && pv.t === 'ptr') {
      if (kind === 'cap' && pv.cap && pv.cap.tag) {
        var x0 = xOf(Math.max(pv.cap.base, regs[0] ? regs[0].lo : 0)), x1 = xOf(pv.cap.end);
        if (x0 === null) x0 = xOf(pv.a);
        if (x1 === null) x1 = x0 !== null ? x0 + CW : null;
        if (x0 !== null && x1 !== null) {
          var rev = pv.cap.life !== null && sn.objs[pv.cap.life].state === 'freed';
          s.appendChild(W.svg('path', { class: 'bracket' + (rev ? ' revoked' : ''), d: 'M' + (x0 + 1) + ' ' + (top - 2) + 'V' + (top - 9) + 'H' + (x1 - 1) + 'V' + (top - 2) }));
          s.appendChild(W.svg('text', { class: 'cap-lbl' + (rev ? ' revoked' : ''), x: x0 + 3, y: top - 13, style: 'font-size:10.5px',
            text: ptrName + ' [' + hx(pv.cap.base) + ', ' + hx(pv.cap.end) + ')' + (rev ? ' ' + W.t('revoked_word') : '') }));
        }
      } else {
        var px = xOf(pv.a);
        if (px !== null) {
          s.appendChild(W.svg('path', { class: 'probe', d: 'M' + (px + CW / 2 - 5) + ' ' + (top - 12) + 'L' + (px + CW / 2) + ' ' + (top - 4) + 'L' + (px + CW / 2 + 5) + ' ' + (top - 12) + 'Z' }));
          s.appendChild(W.svg('text', { class: 'addr', x: px + CW / 2 + 8, y: top - 6, style: 'font-size:10.5px', text: ptrName + (kind === 'cap' ? ' ' + W.t('mc_notag') : '') }));
        }
      }
    }
    var firstAcc = (sn.access || [])[0];
    if (firstAcc) { var fx = xOf(firstAcc.addr); if (fx !== null) s.setAttribute('data-focus', (fx / Wd).toFixed(4)); }
    else if (pv && pv.t === 'ptr') { var ax = xOf(pv.a); if (ax !== null) s.setAttribute('data-focus', (ax / Wd).toFixed(4)); }
    return s;
  }

  /* what happened on one machine at one step, in a sentence or two */
  function stepText(res, k, i, legal) {
    var step = res.steps[i], sn = step.machines[k], st = res.stmts.filter(function (x) { return x.line === step.line; })[0];
    var prev = i > 0 ? res.steps[i - 1].machines[k] : null;
    if (prev && prev.status) return W.t('mc_already', { line: prev.status.line });
    var parts = [], r = res.result[k];
    var v = st.dst ? sn.vars[st.dst] : null;
    if (st.op === 'malloc' || st.op === 'local') {
      var nm = st.dst || st.name, pv = sn.vars[nm], o = sn.objs[pv.obj];
      var reused = sn.objs.filter(function (x) { return x.id !== o.id && x.where === o.where && x.lo === o.lo && x.where === 'heap'; });
      parts.push(W.t('mc_t_alloc', { v: nm, a: hx(pv.a), n: o.hi - o.lo }) + (reused.length ? ' ' + W.t('mc_t_reused', { o: reused[reused.length - 1].name }) : ''));
      if (k === 'cap') parts.push(capText(sn, pv));
    } else if (st.op === 'call') parts.push(W.t('mc_t_call', { f: st.name }));
    else if (st.op === 'ret') parts.push(W.t(k === 'cap' ? 'mc_t_ret_cap' : k === 'asan' ? 'mc_t_ret_asan' : 'mc_t_ret'));
    else if (st.op === 'struct') parts.push(W.t('mc_t_struct', { s: st.name }));
    else if (st.op === 'free' && !sn.status) parts.push(W.t('mc_t_free_' + k, { o: st.ptr }));
    else if (v && !sn.status) parts.push(st.dst + ' = ' + fmtVal(sn, k, v) + (k === 'cap' && v.t === 'ptr' ? ' · ' + capText(sn, v) : ''));
    var acc = sn.access || [], ok = acc.filter(function (a) { return a.ok; }).length;
    if (ok && st.op !== 'free') parts.push(W.t(acc[0].write ? 'mc_t_writes' : 'mc_t_reads', { n: ok, at: where(sn, k, acc[0].addr) }));
    r.effects.filter(function (e) { return e.line === step.line; }).forEach(function (e) { parts.push({ s: effectText(e, sn) }); });
    r.prints.filter(function (p) { return p.line === step.line; }).forEach(function (p) { parts.push(W.t('mc_t_prints', { t: p.text })); });
    if (sn.status && sn.status.line === step.line) parts.push({ s: stopText(sn.status, legal) });
    /* the effect and stop phrases are written to stand inside a table cell: here they open a sentence */
    return parts.map(function (t) {
      if (typeof t === 'object') t = t.s.charAt(0).toUpperCase() + t.s.slice(1);
      return /[.!?»”]$/.test(t) ? t : t + '.';
    }).join(' ');
  }

  W.register('machine', function (root) {
    var E = W.EDU, presets = (E.machine || {}).presets || [];
    if (!presets.length) throw new Error('no machine presets');
    var f = W.shell(root, W.t('mc_title'), '<span class="model">' + W.t('model') + '</span>: ' + W.t('mc_foot_model') + ' · <span class="rec">' + W.t('recorded') + '</span>: ' + W.t('mc_foot_rec'));
    var titles = {};
    (E.catalog || []).forEach(function (r) { titles[r.program] = r; });
    var state = { preset: presets[0].program, code: presets[0].code, shrink: true, res: null, i: 0 };

    /* toolbar */
    var pickId = W.nextId('mc-pick');
    var pick = W.el('select', { id: pickId, class: 'mc-pick' });
    presets.forEach(function (p) {
      pick.appendChild(W.el('option', { value: p.program, text: p.program.slice(0, 2) + ' · ' + (titles[p.program] ? titles[p.program].title : p.program) }));
    });
    var own = W.el('option', { value: '', text: W.t('mc_own') });
    var editBtn = W.el('button', { type: 'button', class: 'btn', 'aria-expanded': 'false', text: W.t('mc_edit') });
    var shrinkId = W.nextId('mc-shrink');
    var shrink = W.el('input', { type: 'checkbox', id: shrinkId, checked: true });
    f.body.appendChild(W.el('div', { class: 'mc-bar' }, [
      W.el('label', { for: pickId, class: 'mc-lbl', text: W.t('mc_pick') }), pick, editBtn,
      W.el('label', { class: 'mc-check', for: shrinkId }, [shrink, ' ', W.t('mc_shrink')])]));
    var shrinkNote = W.el('p', { class: 'mc-note', hidden: true, text: W.t('mc_shrink_off') });
    f.body.appendChild(shrinkNote);

    /* editor */
    var taId = W.nextId('mc-code');
    var ta = W.el('textarea', { id: taId, class: 'mc-code', rows: 11, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-describedby': taId + '-help' });
    var runBtn = W.el('button', { type: 'button', class: 'btn primary', text: '▶ ' + W.t('mc_run') });
    var editor = W.el('div', { class: 'mc-editor', hidden: true }, [
      W.el('label', { for: taId, class: 'mc-lbl', text: W.t('mc_code') }), ta,
      W.el('p', { id: taId + '-help', class: 'mc-help', html: W.t('mc_help') }),
      W.el('div', { class: 'controls' }, [runBtn])]);
    f.body.appendChild(editor);
    var err = W.el('p', { class: 'mc-err', role: 'alert', hidden: true });
    f.body.appendChild(err);

    /* listing and controls */
    var listing = W.el('pre', { class: 'src mc-listing', tabindex: '0', 'aria-label': W.t('mc_listing') });
    var narr = W.el('div', { class: 'narr mc-narr', 'aria-live': 'polite' });
    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var next = W.el('button', { class: 'btn primary', type: 'button', 'aria-label': W.t('next_step'), text: W.t('step') + ' →' });
    var end = W.el('button', { class: 'btn', type: 'button', text: W.t('mc_to_end') + ' ⇥' });
    var range = W.el('input', { type: 'range', min: 0, max: 0, value: 0, 'aria-label': W.t('scrub') });
    var count = W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)' });
    f.body.appendChild(W.el('div', { class: 'mc-grid' }, [listing, W.el('div', { class: 'mc-side' }, [
      W.el('div', { class: 'controls' }, [prev, next, end, range, count]), narr])]));

    /* lanes */
    var lanes = {};
    var laneBox = W.el('div', { class: 'mc-lanes' });
    M.MACHINES.forEach(function (k) {
      var tag = W.el('span', { class: 'tag plain' });
      var mem = W.el('div', { class: 'mem mc-mem' });
      var vars = W.el('table', { class: 'mc-vars' });
      var lane = W.el('section', { class: 'mc-lane mc-' + k, 'aria-label': W.t(LANE[k]) }, [
        W.el('div', { class: 'mc-lane-head' }, [W.el('b', { text: W.t(LANE[k]) }), tag, W.prov('model')]),
        W.el('p', { class: 'mc-ev' }),
        W.el('div', { class: 'mc-lane-body' }, [mem, W.el('div', { class: 'mc-vars-box' }, vars)])]);
      lanes[k] = { el: lane, tag: tag, mem: mem, vars: vars, ev: lane.querySelector('.mc-ev') };
      laneBox.appendChild(lane);
    });
    f.body.appendChild(laneBox);

    /* the verdicts */
    var verdicts = W.el('div', { class: 'mc-verdicts' });
    f.body.appendChild(verdicts);

    function isLegal() { return !!(state.preset && titles[state.preset] && titles[state.preset].kind === 'legal-c'); }
    function load(code) {
      state.code = code;
      var res = M.run(code, state.shrink);
      listing.innerHTML = '';
      var code_ = W.el('code');
      code.split('\n').forEach(function (l, i) { code_.appendChild(W.el('span', { class: 'ln', 'data-ln': i + 1, text: l || ' ' })); });
      listing.appendChild(code_);
      if (res.error) {
        err.hidden = false;
        err.textContent = W.t('mc_err_line', { line: res.error.line }) + ' ' + W.t('mc_err_' + res.error.key, { a: res.error.arg });
        state.res = null;
        laneBox.hidden = true; verdicts.hidden = true; narr.textContent = ''; range.max = 0; count.textContent = '';
        [prev, next, end].forEach(function (b) { b.disabled = true; });
        var l = listing.querySelector('.ln[data-ln="' + res.error.line + '"]');
        if (l) l.classList.add('hl-bad');
        return;
      }
      err.hidden = true; laneBox.hidden = false; verdicts.hidden = false;
      state.res = res;
      range.max = res.steps.length - 1;
      go(0);
      drawVerdicts();
    }
    function go(n) {
      var res = state.res;
      if (!res) return;
      state.i = Math.max(0, Math.min(res.steps.length - 1, n));
      var i = state.i, step = res.steps[i], last = i === res.steps.length - 1, legal = isLegal();
      listing.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      var anyStop = M.MACHINES.some(function (k) { var s = step.machines[k].status; return s && s.line === step.line; });
      var l = listing.querySelector('.ln[data-ln="' + step.line + '"]');
      if (l) {
        l.classList.add(anyStop ? 'hl-bad' : 'hl');
        var lh = l.offsetHeight || 20;
        listing.scrollTop = Math.max(0, Math.round((l.offsetTop - listing.clientHeight / 2) / lh) * lh);
      }
      narr.innerHTML = '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: res.steps.length }) + ' · ' + W.t('mc_line', { n: step.line }) }));
      narr.appendChild(W.el('code', { text: state.code.split('\n')[step.line - 1].trim() }));
      M.MACHINES.forEach(function (k) {
        var sn = step.machines[k], L = lanes[k];
        var r = { verdict: sn.status ? (sn.status.kind === 'unknown' ? 'unknown' : 'stopped') : last ? res.result[k].verdict : 'running',
          status: sn.status };
        var t = verdictTag(r, legal && k === 'cap', last);
        L.tag.className = 'tag ' + t[0]; L.tag.textContent = t[1];
        L.ev.textContent = stepText(res, k, i, legal && k === 'cap');
        L.mem.innerHTML = '';
        L.mem.appendChild(strip(sn, k, step, sn.ptrs[0]));
        W.focusScroll(L.mem);
        L.vars.innerHTML = '';
        var names = Object.keys(sn.vars);
        if (!names.length) L.vars.appendChild(W.el('tr', null, W.el('td', { class: 'mc-none', text: W.t('mc_novars') })));
        names.forEach(function (nm) {
          var v = sn.vars[nm];
          L.vars.appendChild(W.el('tr', null, [W.el('th', { scope: 'row', text: nm }),
            W.el('td', { text: k === 'cap' && v.t === 'ptr' ? capText(sn, v) + ' → ' + where(sn, k, v.a) : fmtVal(sn, k, v) })]));
        });
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + res.steps.length;
      range.setAttribute('aria-valuetext', W.t('step_n', { n: i + 1, of: res.steps.length }));
      prev.disabled = i === 0; next.disabled = last; end.disabled = last;
    }
    function drawVerdicts() {
      var res = state.res, legal = isLegal();
      verdicts.innerHTML = '';
      var row = state.preset ? (E.matrix || []).filter(function (x) { return x.prog === state.preset; })[0] : null;
      verdicts.appendChild(W.el('p', { class: 'outcome-title', text: W.t('mc_verdicts') }));
      var list = W.el('div', { class: 'mc-vlist' + (row ? ' with-rec' : '') });
      M.MACHINES.forEach(function (k) {
        var r = res.result[k], t = verdictTag(r, legal && k === 'cap', true);
        var model = W.el('div', { class: 'mc-vcell' }, [W.el('span', { class: 'mc-vh' }, [W.t('mc_th_model') + ' ', W.prov('model')]),
          W.el('span', { class: 'tag ' + t[0], text: t[1] })]);
        if (r.verdict === 'missed') model.appendChild(W.el('ul', { class: 'mc-eff' }, r.effects.map(function (e) {
          return W.el('li', { text: W.t('mc_line', { n: e.line }) + ': ' + effectText(e, res.steps[res.steps.length - 1].machines[k]) });
        })));
        if (r.prints.length) model.appendChild(W.el('div', { class: 'mc-prints', text: W.t('mc_printed') + ' ' + r.prints.map(function (p) { return p.text; }).join(' · ') }));
        var cells = [W.el('b', { class: 'mc-vm', text: W.t(LANE[k]) }), model];
        if (row) {
          var c = row.cells[MATRIX_COL[k]];
          var recStop = !!c && (c.kind === 'caught' || (c.kind === 'legal' && c.cause !== undefined));
          var same = c && recStop === (r.verdict === 'stopped') &&
            (!recStop || (k === 'cap' ? c.cause === r.status.code : k === 'asan' ? c.report === r.status.code : !!c.libc));
          cells.push(W.el('div', { class: 'mc-vcell' }, [W.el('span', { class: 'mc-vh' }, [W.t('mc_th_rec') + ' ', W.prov('rec')])].concat(c ? [
            W.el('span', { class: 'tag ' + c.cls, text: c.text }),
            W.el('span', { class: 'mc-agree ' + (same ? 'yes' : 'no'), text: same ? '✓ ' + W.t('mc_agree') : '✗ ' + W.t('mc_differ') })]
            : [W.el('span', { class: 'tag plain', text: W.t('pending') })])));
        }
        list.appendChild(W.el('div', { class: 'mc-vrow' }, cells));
      });
      verdicts.appendChild(list);
      if (row) verdicts.appendChild(W.el('p', { class: 'mc-note', text: W.t('mc_rec_note', { p: state.preset.slice(0, 2) }) }));
    }

    pick.addEventListener('change', function () {
      var p = presets.filter(function (x) { return x.program === pick.value; })[0];
      if (!p) return;
      if (own.parentNode) own.parentNode.removeChild(own);
      state.preset = p.program; ta.value = p.code; load(p.code);
    });
    editBtn.addEventListener('click', function () {
      var open = editor.hidden;
      editor.hidden = !open; editBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { ta.value = state.code; ta.focus(); }
    });
    runBtn.addEventListener('click', function () {
      var p = presets.filter(function (x) { return x.program === state.preset; })[0];
      if (!p || ta.value !== p.code) {
        state.preset = null;
        if (!own.parentNode) pick.appendChild(own);
        pick.value = '';
      }
      load(ta.value);
    });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runBtn.click(); } });
    shrink.addEventListener('change', function () {
      state.shrink = shrink.checked; shrinkNote.hidden = shrink.checked;
      if (state.res || state.code) load(state.code);
    });
    prev.addEventListener('click', function () { go(state.i - 1); });
    next.addEventListener('click', function () { go(state.i + 1); });
    end.addEventListener('click', function () { go(state.res ? state.res.steps.length - 1 : 0); });
    range.addEventListener('input', function () { go(+range.value); });
    f.shell.addEventListener('keydown', function (e) {
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { go(state.i + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { go(state.i - 1); e.preventDefault(); }
    });
    window.addEventListener('resize', function () { M.MACHINES.forEach(function (k) { W.focusScroll(lanes[k].mem); }); });
    ta.value = state.code;
    load(state.code);
  });
})();
