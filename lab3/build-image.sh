#!/usr/bin/env bash
# build-image.sh: Lab 3's Linux image for QEMU (the course's Lab 3 page, "Build the Linux image"). Run it from a fresh
# work directory TOP that already holds capstone-c, built at the commit llvm-capstone pins (Lab 3, "Build the pieces", step 1):
#   TOP=/path/to/work bash lab3/build-image.sh
# At caplifive-buildroot 8fd1ea12 the README's `make TARGET=qemu setup` stops on a fresh clone (a submodule with no URL,
# and a file make writes into components/opensbi), so the submodules are initialised by path first. Dropbear is added
# because capstone-vm logs in to the guest over SSH.
set -u
TOP=${TOP:?set TOP to your work directory}
JOBS=${JOBS:-12}
cd "$TOP"
git clone -q https://github.com/project-starch/caplifive-buildroot caplifive-buildroot && git -C caplifive-buildroot checkout -q 8fd1ea1249a99a16ffe40886161e9a55831fdbdf
cd "$TOP/caplifive-buildroot"
git submodule update --init --recursive -- buildroot components/linux components/opensbi package/capstone-sbi-domain/capstone-sbi; echo "submodule rc=$?"
echo "components/linux entries: $(ls components/linux | wc -l)"
make TARGET=qemu JOBS=$JOBS setup; echo "setup rc=$?"
sed -i "s/^BR2_JLEVEL=.*/BR2_JLEVEL=$JOBS/" build-qemu/.config
echo 'BR2_PACKAGE_DROPBEAR=y' >> build-qemu/.config
LD_LIBRARY_PATH="" make -C buildroot BR2_EXTERNAL="$PWD" O="$PWD/build-qemu" olddefconfig; echo "olddefconfig rc=$?"
ln -sfn build-qemu build
make TARGET=qemu JOBS=$JOBS build CAPSTONE_CC_PATH="$TOP/capstone-c"; echo "build rc=$?"
# make can print success after Buildroot failed: check the three files
ls -la build-qemu/images/Image build-qemu/images/fw_jump.elf build-qemu/images/rootfs.ext2
