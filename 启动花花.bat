@echo off
chcp 65001 >nul
cd /d E:\photos
echo 正在启动大熊猫花花聊天服务...
echo 关闭这个窗口就会停止服务
py app.py
pause
