	.attribute	4, 16
	.attribute	5, "rv64i2p1_m2p0_a2p1_f2p2_d2p2_zicsr2p0_zmmul1p0_zaamo1p0_zalrsc1p0"
	.file	"04-stack-overflow.c"
	.text
	.globl	main                            # -- Begin function main
	.p2align	2
	.type	main,@function
main:                                   # @main
# %bb.0:                                # %entry
	cincoffsetimm	sp, sp, -112
	sd	ra, 96(sp)                      # 8-byte Folded Spill
	stc	s0, 80(sp)                      # 16-byte Folded Spill
	stc	s1, 64(sp)                      # 16-byte Folded Spill
	stc	s2, 48(sp)                      # 16-byte Folded Spill
	stc	s3, 32(sp)                      # 16-byte Folded Spill
	stc	s4, 16(sp)                      # 16-byte Folded Spill
	cincoffsetimm	s0, sp, 112
	li	a2, 2
	blt	a0, a2, .LBB0_2
# %bb.1:                                # %cond.true
	ldc	s1, 16(a1)
	j	.LBB0_3
.LBB0_2:
	li	a0, 24
.Lpcrel_hi0:
	auipc	a1, %pcrel_hi(.L.str)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi0)
	add	a0, a1, a0
	scc	s1, gp, a1
	shrink	s1, a1, a0
.LBB0_3:                                # %cond.end
.Lpcrel_hi1:
	auipc	a0, %pcrel_hi(strlen)
	addi	a0, a0, %pcrel_lo(.Lpcrel_hi1)
	mv	a1, a0
	movc	a0, s1
	jalr	a1
	addi	a1, a0, 1
	li	a0, 69
.Lpcrel_hi2:
	auipc	a2, %pcrel_hi(.L.str.1)
	addi	a2, a2, %pcrel_lo(.Lpcrel_hi2)
	add	a3, a2, a0
	scc	a0, gp, a2
	shrink	a0, a2, a3
.Lpcrel_hi3:
	auipc	a2, %pcrel_hi(printf)
	addi	a2, a2, %pcrel_lo(.Lpcrel_hi3)
	mv	s3, a2
	jalr	s3
.Lpcrel_hi4:
	auipc	a0, %pcrel_hi(stdout)
	li	s4, 16
	addi	a0, a0, %pcrel_lo(.Lpcrel_hi4)
	add	a1, a0, s4
	scc	a2, gp, a0
	shrink	a2, a0, a1
	ldc	a0, 0(a2)
.Lpcrel_hi5:
	auipc	a1, %pcrel_hi(fflush)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi5)
	jalr	a1
.Lpcrel_hi6:
	auipc	a0, %pcrel_hi(strcpy)
	cincoffsetimm	s2, s0, -112
	addi	a0, a0, %pcrel_lo(.Lpcrel_hi6)
	mv	a1, s2
	add	s4, a1, s4
	shrink	s2, a1, s4
	mv	a2, a0
	movc	a0, s2
	movc	a1, s1
	jalr	a2
	li	a0, 11
.Lpcrel_hi7:
	auipc	a1, %pcrel_hi(.L.str.3)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi7)
	add	a2, a1, a0
	scc	a0, gp, a1
	shrink	a0, a1, a2
	movc	a1, s2
	jalr	s3
	li	a0, 31
.Lpcrel_hi8:
	auipc	a1, %pcrel_hi(.L.str.2)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi8)
	add	a2, a1, a0
	scc	a0, gp, a1
	shrink	a0, a1, a2
.Lpcrel_hi9:
	auipc	a1, %pcrel_hi(puts)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi9)
	jalr	a1
	li	a0, 0
	ld	ra, 96(sp)                      # 8-byte Folded Reload
	ldc	s0, 80(sp)                      # 16-byte Folded Reload
	ldc	s1, 64(sp)                      # 16-byte Folded Reload
	ldc	s2, 48(sp)                      # 16-byte Folded Reload
	ldc	s3, 32(sp)                      # 16-byte Folded Reload
	ldc	s4, 16(sp)                      # 16-byte Folded Reload
	cincoffsetimm	sp, sp, 112
	ret
.Lfunc_end0:
	.size	main, .Lfunc_end0-main
                                        # -- End function
	.type	.L.str,@object                  # @.str
	.section	.rodata.str1.1,"aMS",@progbits,1
.L.str:
	.asciz	"AAAAAAAAAAAAAAAAAAAAAAA"
	.size	.L.str, 24

	.type	.L.str.1,@object                # @.str.1
.L.str.1:
	.asciz	"EDU_READY:04-stack-overflow copying %zu bytes into a 16-byte buffer\n"
	.size	.L.str.1, 69

	.type	.L.str.2,@object                # @.str.2
.L.str.2:
	.asciz	"EDU_SURVIVED:04-stack-overflow"
	.size	.L.str.2, 31

	.type	.L.str.3,@object                # @.str.3
.L.str.3:
	.asciz	"Hello, %s\n"
	.size	.L.str.3, 11

	.ident	"clang version 22.0.0git (https://github.com/project-starch/llvm-capstone.git 29027126f39b8b19c43e27017c12ccbf7300b36d)"
	.section	".note.GNU-stack","",@progbits
	.addrsig
