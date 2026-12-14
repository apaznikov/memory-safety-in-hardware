"""main-calls.py LLVM_BIN IMAGE...: the functions each image's main calls, in order, resolved from auipc/addi pairs."""
import subprocess,re,sys
L=sys.argv[1]
for f in sys.argv[2:]:
    syms={int(a,16):n for a,t,n in (l.split() for l in subprocess.check_output([L+'/llvm-nm',f],text=True).splitlines() if len(l.split())==3) if t in 'Tt' and not n.startswith('.')}
    d=subprocess.check_output([L+'/llvm-objdump','-d','--no-show-raw-insn','--triple=capstone64-unknown-elf',f],text=True).splitlines()
    inmain=False; regs={}; calls=[]
    def imm(x): return -int(x[1:],0) if x.startswith('-') else int(x,0)
    for l in d:
        if re.match(r'^[0-9a-f]+ <main>:',l): inmain=True; continue
        if inmain and re.match(r'^[0-9a-f]+ <[^.]',l): break
        if not inmain: continue
        m=re.match(r'\s*([0-9a-f]+):\s+(\S+)\s+(.*)',l)
        if not m: continue
        pc=int(m[1],16); op=m[2]; a=[x.strip() for x in m[3].split(',')]
        if op=='auipc':
            v=int(a[1],16); v=v-(1<<20) if v>=(1<<19) else v; regs[a[0]]=pc+(v<<12)
        elif op=='addi' and a[1] in regs: regs[a[0]]=regs[a[1]]+imm(a[2])
        elif op=='mv' and a[1] in regs: regs[a[0]]=regs[a[1]]
        elif op=='jalr': calls.append(syms.get(regs.get(a[0]),'?'))
    print(f.split('/')[-1], calls)
