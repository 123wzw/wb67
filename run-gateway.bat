@echo off
chcp 65001 >nul
title Virtual VTuber Gateway
echo ========================================
echo   Virtual VTuber - 服务端网关
echo ========================================
echo.

cd /d "%~dp0gateway"

if not exist "node_modules" (
    echo [INFO] 检测到未安装依赖，正在安装...
    call npm install
)

echo [启动] 服务端网关端口 3000 ...
echo.
echo   HTTP/WebSocket: http://localhost:3000
echo   Frontend WS:    ws://localhost:3000/ws/frontend
echo   AI WS:          ws://localhost:3000/ws/ai
echo.
echo   按 Ctrl+C 停止服务
echo ========================================
echo.

call npm start
pause
