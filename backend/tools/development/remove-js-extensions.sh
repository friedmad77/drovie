#!/bin/bash

echo "🔧 Removing .js extensions from imports for TypeScript..."

# Remove .js extensions that were added (TypeScript needs .ts paths not .js)
find src -name "*.ts" -type f | xargs sed -i '' "s|\.js'|'|g"

echo "✅ .js extensions removed!"