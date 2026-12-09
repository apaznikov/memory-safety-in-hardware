; ModuleID = 'capstone/edu/memsafety/programs/04-stack-overflow.c'
source_filename = "capstone/edu/memsafety/programs/04-stack-overflow.c"
target datalayout = "e-m:e-p:64:128-p200:128:128:128:64-i64:64-i128:128-n32:64-S128-ni:200-A200-P200-G200"
target triple = "capstone64-unknown-unknown-elf"

@.str = private unnamed_addr addrspace(200) constant [24 x i8] c"AAAAAAAAAAAAAAAAAAAAAAA\00", align 1
@.str.1 = private unnamed_addr addrspace(200) constant [69 x i8] c"EDU_READY:04-stack-overflow copying %zu bytes into a 16-byte buffer\0A\00", align 1
@stdout = external dso_local local_unnamed_addr addrspace(200) constant ptr addrspace(200), align 16
@.str.2 = private unnamed_addr addrspace(200) constant [31 x i8] c"EDU_SURVIVED:04-stack-overflow\00", align 1
@.str.3 = private unnamed_addr addrspace(200) constant [11 x i8] c"Hello, %s\0A\00", align 1

; Function Attrs: nofree nounwind
define dso_local noundef signext i32 @main(i32 noundef signext %argc, ptr addrspace(200) noundef readonly captures(none) %argv) local_unnamed_addr addrspace(200) #0 {
entry:
  %buf.i = alloca [16 x i8], align 1, addrspace(200)
  %cmp = icmp sgt i32 %argc, 1
  br i1 %cmp, label %cond.true, label %cond.end

cond.true:                                        ; preds = %entry
  %arrayidx = getelementptr inbounds nuw i8, ptr addrspace(200) %argv, i64 16
  %0 = load ptr addrspace(200), ptr addrspace(200) %arrayidx, align 16, !tbaa !3
  br label %cond.end

cond.end:                                         ; preds = %entry, %cond.true
  %cond = phi ptr addrspace(200) [ %0, %cond.true ], [ @.str, %entry ]
  %call = tail call addrspace(200) i64 @strlen(ptr addrspace(200) noundef %cond) #4
  %add = add i64 %call, 1
  %call1 = tail call signext addrspace(200) i32 (ptr addrspace(200), ...) @printf(ptr addrspace(200) noundef @.str.1, i64 noundef %add)
  %1 = load ptr addrspace(200), ptr addrspace(200) @stdout, align 16, !tbaa !8
  %call2 = tail call signext addrspace(200) i32 @fflush(ptr addrspace(200) noundef %1)
  call addrspace(200) void @llvm.lifetime.start.p200(ptr addrspace(200) %buf.i) #4
  %call.i = call addrspace(200) ptr addrspace(200) @strcpy(ptr addrspace(200) noundef %buf.i, ptr addrspace(200) noundef readonly %cond) #4
  %call2.i = call signext addrspace(200) i32 (ptr addrspace(200), ...) @printf(ptr addrspace(200) noundef @.str.3, ptr addrspace(200) noundef %buf.i)
  call addrspace(200) void @llvm.lifetime.end.p200(ptr addrspace(200) %buf.i) #4
  %call3 = call signext addrspace(200) i32 @puts(ptr addrspace(200) noundef @.str.2)
  ret i32 0
}

; Function Attrs: mustprogress nocallback nofree nosync nounwind willreturn memory(argmem: readwrite)
declare void @llvm.lifetime.start.p200(ptr addrspace(200) captures(none)) addrspace(200) #1

; Function Attrs: nofree nounwind
declare dso_local noundef signext i32 @printf(ptr addrspace(200) noundef readonly captures(none), ...) local_unnamed_addr addrspace(200) #0

; Function Attrs: mustprogress nocallback nofree nounwind willreturn memory(argmem: read)
declare dso_local i64 @strlen(ptr addrspace(200) noundef captures(none)) local_unnamed_addr addrspace(200) #2

; Function Attrs: nofree nounwind
declare dso_local noundef signext i32 @fflush(ptr addrspace(200) noundef captures(none)) local_unnamed_addr addrspace(200) #0

; Function Attrs: nofree nounwind
declare dso_local noundef signext i32 @puts(ptr addrspace(200) noundef readonly captures(none)) local_unnamed_addr addrspace(200) #0

; Function Attrs: mustprogress nocallback nofree nosync nounwind willreturn memory(argmem: readwrite)
declare void @llvm.lifetime.end.p200(ptr addrspace(200) captures(none)) addrspace(200) #1

; Function Attrs: mustprogress nocallback nofree nounwind willreturn memory(argmem: readwrite)
declare dso_local ptr addrspace(200) @strcpy(ptr addrspace(200) noalias noundef returned writeonly, ptr addrspace(200) noalias noundef readonly captures(none)) local_unnamed_addr addrspace(200) #3

attributes #0 = { nofree nounwind "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #1 = { mustprogress nocallback nofree nosync nounwind willreturn memory(argmem: readwrite) }
attributes #2 = { mustprogress nocallback nofree nounwind willreturn memory(argmem: read) "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #3 = { mustprogress nocallback nofree nounwind willreturn memory(argmem: readwrite) "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #4 = { nounwind }

!llvm.module.flags = !{!0, !1}
!llvm.ident = !{!2}

!0 = !{i32 1, !"wchar_size", i32 4}
!1 = !{i32 7, !"frame-pointer", i32 1}
!2 = !{!"clang version 22.0.0git (https://github.com/project-starch/llvm-capstone.git 29027126f39b8b19c43e27017c12ccbf7300b36d)"}
!3 = !{!4, !4, i64 0}
!4 = !{!"p1 omnipotent char", !5, i64 0}
!5 = !{!"any pointer", !6, i64 0}
!6 = !{!"omnipotent char", !7, i64 0}
!7 = !{!"Simple C/C++ TBAA"}
!8 = !{!9, !9, i64 0}
!9 = !{!"p1 _ZTS8_IO_FILE", !5, i64 0}
