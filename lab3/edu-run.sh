#!/bin/sh
# edu-run.sh PROGRAM [ARGUMENT...]: run the control program, then PROGRAM.dom, and print the markers the
# course's grader reads. Run it from the directory that holds smoke.dom and PROGRAM.dom.
cd "$(dirname "$0")" || exit 2
# The launcher prints its "capstone-exec: domain fault cause=..." line only on a terminal or with this set.
export CAPSTONE_EXEC_DIAGNOSTICS=1
./smoke.dom; echo "EDU_EXIT:control-smoke:$?"
p=$1; shift
echo "EDU_BEGIN:$p"
./"$p".dom "$@" 2>&1; rc=$?
echo "EDU_EXIT:$p:$rc"
echo "EDU_DONE"
