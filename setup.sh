#!/bin/bash

echo "=========================================="
echo "  WEB-TO-FIGMA CONVERTER - AUTO SETUP"
echo "=========================================="
echo ""

# Check if in correct directory
if [ ! -f "README.md" ]; then
    echo "❌ Error: Please run this script from the COMPLETE-PROJECT directory"
    exit 1
fi

# Install plugin
echo "📦 Installing plugin dependencies..."
cd plugin
npm install
if [ $? -ne 0 ]; then
    echo "❌ Plugin installation failed"
    exit 1
fi

echo "🔨 Building plugin..."
npm run build
if [ $? -ne 0 ]; then
    echo "❌ Plugin build failed"
    exit 1
fi

# Verify plugin files
if [ ! -f "dist/code.js" ]; then
    echo "❌ dist/code.js not created"
    exit 1
fi
echo "✅ Plugin built successfully"

# Install scraper
echo ""
echo "📦 Installing scraper dependencies..."
cd ../scraper
npm install
if [ $? -ne 0 ]; then
    echo "❌ Scraper installation failed"
    exit 1
fi

echo "🌐 Installing Playwright browsers..."
npx playwright install chromium

echo "🔨 Building scraper..."
npm run build
if [ $? -ne 0 ]; then
    echo "❌ Scraper build failed"
    exit 1
fi

# Verify scraper files
if [ ! -f "dist/server.js" ]; then
    echo "❌ dist/server.js not created"
    exit 1
fi
echo "✅ Scraper built successfully"

echo ""
echo "=========================================="
echo "  ✅ SETUP COMPLETE!"
echo "=========================================="
echo ""
echo "Next steps:"
echo "1. Start server: cd scraper && npm start"
echo "2. Open Figma Desktop App"
echo "3. Plugins → Development → Import plugin from manifest"
echo "4. Select: $(pwd)/../plugin/manifest.json"
echo "5. Run plugin and import websites!"
echo ""
