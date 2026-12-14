	.attribute	4, 16
	.attribute	5, "rv64i2p1_m2p0_a2p1_f2p2_d2p2_zicsr2p0_zmmul1p0_zaamo1p0_zalrsc1p0"
	.file	"01-heap-overflow.c"
	.text
	.globl	main                            # -- Begin function main
	.p2align	2
	.type	main,@function
main:                                   # @main
# %bb.0:                                # %entry
	cincoffsetimm	sp, sp, -80
	sd	ra, 64(sp)                      # 8-byte Folded Spill
	stc	s0, 48(sp)                      # 16-byte Folded Spill
	stc	s1, 32(sp)                      # 16-byte Folded Spill
	stc	s2, 16(sp)                      # 16-byte Folded Spill
	stc	s3, 0(sp)                       # 16-byte Folded Spill
	cincoffsetimm	s0, sp, 80
	li	a2, 2
	blt	a0, a2, .LBB0_2
# %bb.1:                                # %cond.true
	ldc	a0, 16(a1)
.Lpcrel_hi0:
	auipc	a1, %pcrel_hi(atoi)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi0)
	jalr	a1
	mv	s2, a0
	j	.LBB0_3
.LBB0_2:
	li	s2, 17
.LBB0_3:                                # %cond.end
.Lpcrel_hi1:
	auipc	a0, %pcrel_hi(malloc)
	addi	a1, a0, %pcrel_lo(.Lpcrel_hi1)
	li	a0, 16
	li	s3, 16
	jalr	a1
	movc	s1, a0
	beqz	s1, .LBB0_8
# %bb.4:                                # %if.end
	li	a0, 68
.Lpcrel_hi2:
	auipc	a1, %pcrel_hi(.L.str)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi2)
	add	a2, a1, a0
	scc	a0, gp, a1
	shrink	a0, a1, a2
.Lpcrel_hi3:
	auipc	a1, %pcrel_hi(printf)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi3)
	mv	a2, a1
	mv	a1, s2
	jalr	a2
.Lpcrel_hi4:
	auipc	a0, %pcrel_hi(stdout)
	addi	a0, a0, %pcrel_lo(.Lpcrel_hi4)
	add	s3, a0, s3
	scc	a1, gp, a0
	shrink	a1, a0, s3
	ldc	a0, 0(a1)
.Lpcrel_hi5:
	auipc	a1, %pcrel_hi(fflush)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi5)
	jalr	a1
	beqz	s2, .LBB0_7
# %bb.5:                                # %for.body.preheader
	cincoffset	a0, s1, s2
	li	a1, 65
	movc	a2, s1
.LBB0_6:                                # %for.body
                                        # =>This Inner Loop Header: Depth=1
	sb	a1, 0(a2)
	cincoffsetimm	a2, a2, 1
	bne	a2, a0, .LBB0_6
.LBB0_7:                                # %for.cond.cleanup
	li	a0, 30
.Lpcrel_hi6:
	auipc	a1, %pcrel_hi(.L.str.1)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi6)
	add	a2, a1, a0
	scc	a0, gp, a1
	shrink	a0, a1, a2
.Lpcrel_hi7:
	auipc	a1, %pcrel_hi(puts)
	addi	a1, a1, %pcrel_lo(.Lpcrel_hi7)
	jalr	a1
.Lpcrel_hi8:
	auipc	a0, %pcrel_hi(free)
	addi	a0, a0, %pcrel_lo(.Lpcrel_hi8)
	mv	a1, a0
	movc	a0, s1
	jalr	a1
	li	a0, 0
	j	.LBB0_9
.LBB0_8:
	li	a0, 1
.LBB0_9:                                # %cleanup
	ld	ra, 64(sp)                      # 8-byte Folded Reload
	ldc	s0, 48(sp)                      # 16-byte Folded Reload
	ldc	s1, 32(sp)                      # 16-byte Folded Reload
	ldc	s2, 16(sp)                      # 16-byte Folded Reload
	ldc	s3, 0(sp)                       # 16-byte Folded Reload
	cincoffsetimm	sp, sp, 80
	ret
.Lfunc_end0:
	.size	main, .Lfunc_end0-main
                                        # -- End function
	.type	.L.str,@object                  # @.str
	.section	.rodata.str1.1,"aMS",@progbits,1
.L.str:
	.asciz	"EDU_READY:01-heap-overflow writing %zu bytes into a 16-byte buffer\n"
	.size	.L.str, 68

	.type	.L.str.1,@object                # @.str.1
.L.str.1:
	.asciz	"EDU_SURVIVED:01-heap-overflow"
	.size	.L.str.1, 30

	.ident	"clang version 22.0.0git (https://github.com/project-starch/llvm-capstone.git 29027126f39b8b19c43e27017c12ccbf7300b36d)"
	.section	".note.GNU-stack","",@progbits
	.addrsig
