@echo off
chcp 65001 >nul
title Virtual VTuber AI Service
echo ========================================
echo   Virtual VTuber - AI变声处理节点
echo ========================================
echo.

cd /d "%~dp0ai-service\src"

echo [INFO] 检查Python环境...
where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] 未检测到Python，请先安装Python 3.10+ 并添加到PATH
    echo         下载地址: https://www.python.org/downloads/
    pause
    exit /b 1
)

echo [启动] AI节点连接到 ws://localhost:3000/ws/ai ...
echo.
echo   等待网关会话分配...
echo   按 Ctrl+C 停止服务
echo ========================================
echo.

python ai_service.py
pause
