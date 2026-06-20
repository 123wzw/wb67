@echo off
chcp 65001 >nul
echo ========================================
echo   Virtual VTuber System - 安装依赖
echo ========================================
echo.

echo [1/3] 安装服务端网关依赖 (Node.js)...
cd /d "%~dp0gateway"
call npm install
if errorlevel 1 (
    echo [ERROR] 服务端依赖安装失败
    pause
    exit /b 1
)
echo [OK] 服务端依赖安装完成
echo.

echo [2/3] 安装AI处理模块依赖 (Python)...
cd /d "%~dp0ai-service"
where python >nul 2>nul
if errorlevel 1 (
    echo [WARNING] 未检测到Python，请先安装Python 3.10+
) else (
    python -m pip install --upgrade pip
    python -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [WARNING] Python依赖安装失败，可尝试手动运行: cd ai-service ^&^& pip install -r requirements.txt
    ) else (
        echo [OK] AI模块依赖安装完成
    )
)
echo.

echo [3/3] 检查前端资源...
echo Three.js 使用CDN加载，无需额外安装
echo.

echo ========================================
echo   安装完成！
echo ========================================
echo.
echo 启动步骤：
echo   1. 双击 run-gateway.bat  启动服务端网关
echo   2. 双击 run-ai.bat       启动AI变声节点
echo   3. 浏览器打开 http://localhost:3000
echo.
pause
