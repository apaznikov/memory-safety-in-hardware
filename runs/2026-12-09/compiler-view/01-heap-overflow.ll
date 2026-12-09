; ModuleID = 'capstone/edu/memsafety/programs/01-heap-overflow.c'
source_filename = "capstone/edu/memsafety/programs/01-heap-overflow.c"
target datalayout = "e-m:e-p:64:128-p200:128:128:128:64-i64:64-i128:128-n32:64-S128-ni:200-A200-P200-G200"
target triple = "capstone64-unknown-unknown-elf"

@.str = private unnamed_addr addrspace(200) constant [68 x i8] c"EDU_READY:01-heap-overflow writing %zu bytes into a 16-byte buffer\0A\00", align 1
@stdout = external dso_local local_unnamed_addr addrspace(200) constant ptr addrspace(200), align 16
@.str.1 = private unnamed_addr addrspace(200) constant [30 x i8] c"EDU_SURVIVED:01-heap-overflow\00", align 1

; Function Attrs: nounwind
define dso_local signext range(i32 0, 2) i32 @main(i32 noundef signext %argc, ptr addrspace(200) noundef readonly captures(none) %argv) local_unnamed_addr addrspace(200) #0 {
entry:
  %cmp = icmp sgt i32 %argc, 1
  br i1 %cmp, label %cond.true, label %cond.end

cond.true:                                        ; preds = %entry
  %arrayidx = getelementptr inbounds nuw i8, ptr addrspace(200) %argv, i64 16
  %0 = load ptr addrspace(200), ptr addrspace(200) %arrayidx, align 16, !tbaa !3
  %call = tail call signext addrspace(200) i32 @atoi(ptr addrspace(200) noundef %0)
  %conv = sext i32 %call to i64
  br label %cond.end

cond.end:                                         ; preds = %entry, %cond.true
  %cond = phi i64 [ %conv, %cond.true ], [ 17, %entry ]
  %call1 = tail call dereferenceable_or_null(16) addrspace(200) ptr addrspace(200) @malloc(i64 noundef 16) #5
  %tobool.not = icmp eq ptr addrspace(200) %call1, null
  br i1 %tobool.not, label %cleanup, label %if.end

if.end:                                           ; preds = %cond.end
  %call2 = tail call signext addrspace(200) i32 (ptr addrspace(200), ...) @printf(ptr addrspace(200) noundef @.str, i64 noundef %cond)
  %1 = load ptr addrspace(200), ptr addrspace(200) @stdout, align 16, !tbaa !8
  %call3 = tail call signext addrspace(200) i32 @fflush(ptr addrspace(200) noundef %1)
  %cmp414.not = icmp eq i64 %cond, 0
  br i1 %cmp414.not, label %for.cond.cleanup, label %for.body

for.cond.cleanup:                                 ; preds = %for.body, %if.end
  %call7 = tail call signext addrspace(200) i32 @puts(ptr addrspace(200) noundef @.str.1)
  tail call addrspace(200) void @free(ptr addrspace(200) noundef nonnull %call1)
  br label %cleanup

for.body:                                         ; preds = %if.end, %for.body
  %i.015 = phi i64 [ %inc, %for.body ], [ 0, %if.end ]
  %arrayidx6 = getelementptr inbounds nuw i8, ptr addrspace(200) %call1, i64 %i.015
  store volatile i8 65, ptr addrspace(200) %arrayidx6, align 1, !tbaa !10
  %inc = add nuw i64 %i.015, 1
  %exitcond.not = icmp eq i64 %inc, %cond
  br i1 %exitcond.not, label %for.cond.cleanup, label %for.body, !llvm.loop !11

cleanup:                                          ; preds = %cond.end, %for.cond.cleanup
  %retval.0 = phi i32 [ 0, %for.cond.cleanup ], [ 1, %cond.end ]
  ret i32 %retval.0
}

; Function Attrs: mustprogress nocallback nofree nounwind willreturn memory(read)
declare dso_local signext i32 @atoi(ptr addrspace(200) noundef captures(none)) local_unnamed_addr addrspace(200) #1

; Function Attrs: mustprogress nofree nounwind willreturn allockind("alloc,uninitialized") allocsize(0) memory(inaccessiblemem: readwrite)
declare dso_local noalias noundef ptr addrspace(200) @malloc(i64 noundef) local_unnamed_addr addrspace(200) #2

; Function Attrs: nofree nounwind
declare dso_local noundef signext i32 @printf(ptr addrspace(200) noundef readonly captures(none), ...) local_unnamed_addr addrspace(200) #3

; Function Attrs: nofree nounwind
declare dso_local noundef signext i32 @fflush(ptr addrspace(200) noundef captures(none)) local_unnamed_addr addrspace(200) #3

; Function Attrs: nofree nounwind
declare dso_local noundef signext i32 @puts(ptr addrspace(200) noundef readonly captures(none)) local_unnamed_addr addrspace(200) #3

; Function Attrs: mustprogress nounwind willreturn allockind("free") memory(argmem: readwrite, inaccessiblemem: readwrite)
declare dso_local void @free(ptr addrspace(200) allocptr noundef captures(none)) local_unnamed_addr addrspace(200) #4

attributes #0 = { nounwind "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #1 = { mustprogress nocallback nofree nounwind willreturn memory(read) "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #2 = { mustprogress nofree nounwind willreturn allockind("alloc,uninitialized") allocsize(0) memory(inaccessiblemem: readwrite) "alloc-family"="malloc" "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #3 = { nofree nounwind "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #4 = { mustprogress nounwind willreturn allockind("free") memory(argmem: readwrite, inaccessiblemem: readwrite) "alloc-family"="malloc" "frame-pointer"="non-leaf" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-features"="+64bit,+i" }
attributes #5 = { allocsize(0) }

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
!10 = !{!6, !6, i64 0}
!11 = distinct !{!11, !12}
!12 = !{!"llvm.loop.mustprogress"}
