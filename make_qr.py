"""生成可分享的二维码图片（存成 qr.png）。

用法：
    py make_qr.py                     # 自动用本机局域网 IP:5000
    py make_qr.py https://xxx.com     # 用自定义地址（比如内网穿透后的公网链接）
"""

import socket
import sys

import qrcode

PORT = 5000


def lan_url(port: int = PORT) -> str:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
    except OSError:
        ip = "127.0.0.1"
    finally:
        sock.close()
    return f"http://{ip}:{port}"


url = sys.argv[1] if len(sys.argv) > 1 else lan_url()
qrcode.make(url, box_size=10, border=2).save("qr.png")
print(f"二维码已生成：{url}\n保存位置：qr.png")
