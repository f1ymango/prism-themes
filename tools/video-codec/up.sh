# up.sh <name>: work/<name>.yuv (960 x 576) -> 1280 x 760, scored
cd "$(dirname "$0")/work"; for n in "$@"; do ffmpeg -hide_banner -loglevel error -y -s 960x576 -pix_fmt yuv420p -r 12 -f rawvideo -i $n.yuv -vf "crop=iw:570:0:0,scale=1280:760:flags=bicubic" -f rawvideo $n.out.yuv & done; wait
node ../score.mjs ${REFV:-m4.yuv} $(for n in "$@"; do echo $n.out.yuv; done)
