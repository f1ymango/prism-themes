# sweep.sh "TAG VAR=.. VAR=.." ... : one pass each, four at a time; sizes differ a little, so compare the "norm" column (Y at 115 KB, 3.9 dB a doubling)
cd "$(dirname "$0")"; i=0
for a in "$@"; do set -- $a; t=$1; shift; env TAG=$t QUIET=1 TRIES=1 WORKERS=4 BASE=45.6 PRI=work/p0.json PRIOUT=work/junk_$t.json "$@" node enc.mjs ${CLIP:-work/in.yuv} work/sw_$t.bin & i=$((i+1)); [ $((i%4)) = 0 ] && wait; done 2>&1 | grep KB | awk '{for(i=1;i<=NF;i++){if($i=="KB")k=$(i-1);if($i=="Y")y=$(i+1)} printf "norm %.2f  %s\n", y-3.9*log(k/115)/log(2), $0}'; wait
