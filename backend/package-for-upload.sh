#!/bin/bash

# Prepares a zip file to upload to your Oracle VPS

# Configuration
# Set these variables or export them before running the script
KEY_PATH="${SSH_KEY_PATH:-/path/to/your/ssh-key.key}"
SERVER_IP="${SERVER_IP:-YOUR_ORACLE_IP}"
SERVER_USER="${SERVER_USER:-ubuntu}"

echo "📦 Packaging project for deployment..."

# Create a clean directory for artifacts
mkdir -p dist

# Zip only necessary files (exclude node_modules, git, env)
zip -r dist/crypto-bot-deploy.zip \
    src \
    package.json \
    package-lock.json \
    Dockerfile \
    docker-compose.yml \
    .env.example

echo "✅ Package created: dist/crypto-bot-deploy.zip"
echo ""
echo "👉 How to upload:"
echo "   scp -i \"$KEY_PATH\" dist/crypto-bot-deploy.zip $SERVER_USER@$SERVER_IP:~/"
echo ""
echo "👉 How to install on server:"
echo "   ssh -i \"$KEY_PATH\" $SERVER_USER@$SERVER_IP"
echo "   unzip -o crypto-bot-deploy.zip"
echo "   # Create .env file from example if it doesn't exist"
echo "   cp .env.example .env"
echo "   nano .env # Edit your secrets"
echo "   sudo docker compose up -d --build"
