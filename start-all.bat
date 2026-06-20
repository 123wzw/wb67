@echo off
chcp 65001 >nul
title Virtual VTuber - All Services
echo ========================================
echo   Virtual VTuber System - 一键启动
echo ========================================
echo.

echo [启动] 服务端网关...
start "VTuber Gateway" cmd /k "%~dp0run-gateway.bat"

timeout /t 3 /nobreak >nul

echo [启动] AI变声处理节点...
start "VTuber AI Service" cmd /k "%~dp0run-ai.bat"

timeout /t 2 /nobreak >nul

echo.
echo ========================================
echo   系统已启动！
echo ========================================
echo.
echo   在浏览器中打开:  http://localhost:3000
echo.
echo   注意：首次运行请先执行 install.bat 安装依赖
echo.
pause
