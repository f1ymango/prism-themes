# judge.sh <name>...: scores of work/<name>.yuv against the 1280 x 760 source: our PSNR and moving error, ffmpeg's average PSNR, SSIM, VMAF
cd "$(dirname "$0")"; bash up.sh "$@"; cd work
for n in "$@"; do (R="-s 1280x760 -pix_fmt yuv420p -r 12 -f rawvideo"; r=$(ffmpeg -hide_banner $R -i $n.out.yuv $R -i ${REFV:-m4.yuv} -lavfi "[0]split=3[a][b][c];[1]split=3[d][e][f];[a][d]psnr;[b][e]ssim;[c][f]libvmaf=n_threads=4" -f null - 2>&1 | grep -oE 'average:[0-9.]+|All:[0-9.]+|VMAF score: [0-9.]+' | tr '\n' ' '); echo "$n $r") & done; wait
