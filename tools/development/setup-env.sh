#!/bin/bash

# Plex Request App - Environment Setup Script
# This script helps you securely configure your TMDB API key

set -e

echo "🎬 Plex Request App - Environment Setup"
echo "========================================"
echo

# Function to validate TMDB API key format
validate_tmdb_key() {
    local key="$1"
    if [[ ${#key} -eq 32 && $key =~ ^[a-f0-9]+$ ]]; then
        return 0
    else
        return 1
    fi
}

# Function to validate OMDb API key format
validate_omdb_key() {
    local key="$1"
    if [[ ${#key} -eq 8 && $key =~ ^[a-f0-9]+$ ]]; then
        return 0
    else
        return 1
    fi
}

# Check if .env already exists
if [ -f ".env" ]; then
    echo "📄 Found existing .env file"
    
    # Check if TMDB key is already configured
    TMDB_CONFIGURED=false
    OMDB_CONFIGURED=false
    
    if grep -q "TMDB_API_KEY=your_tmdb_api_key_here" .env; then
        echo "⚠️  TMDB API key not yet configured"
    elif grep -q "^TMDB_API_KEY=" .env && ! grep -q "^TMDB_API_KEY=$" .env; then
        echo "✅ TMDB API key appears to be configured"
        TMDB_CONFIGURED=true
    else
        echo "⚠️  TMDB API key configuration unclear"
    fi
    
    # Check if OMDb key is already configured
    if grep -q "OMDB_API_KEY=your_omdb_api_key_here" .env; then
        echo "⚠️  OMDb API key not yet configured"
    elif grep -q "^OMDB_API_KEY=" .env && ! grep -q "^OMDB_API_KEY=$" .env; then
        echo "✅ OMDb API key appears to be configured"
        OMDB_CONFIGURED=true
    else
        echo "⚠️  OMDb API key not configured (optional for Rotten Tomatoes ratings)"
    fi
    
    # Check if Trakt is configured
    TRAKT_CONFIGURED=false
    if grep -q "TRAKT_CLIENT_ID=your_trakt_client_id_here" .env; then
        echo "⚠️  Trakt.tv API not yet configured"
    elif grep -q "^TRAKT_CLIENT_ID=" .env && ! grep -q "^TRAKT_CLIENT_ID=$" .env; then
        echo "✅ Trakt.tv API appears to be configured"
        TRAKT_CONFIGURED=true
    else
        echo "⚠️  Trakt.tv not configured (optional for better recommendations)"
    fi
    
    # Check if Jackett is configured
    JACKETT_CONFIGURED=false
    if grep -q "JACKETT_API_KEY=your_jackett_api_key_here" .env; then
        echo "⚠️  Jackett API key not yet configured"
    elif grep -q "^JACKETT_API_KEY=" .env && ! grep -q "^JACKETT_API_KEY=$" .env; then
        echo "✅ Jackett API key appears to be configured"
        JACKETT_CONFIGURED=true
    else
        echo "⚠️  Jackett not configured (optional for admin torrent search)"
    fi
    
    if [ "$TMDB_CONFIGURED" = true ] && [ "$OMDB_CONFIGURED" = true ]; then
        NEEDS_SETUP=false
    else
        NEEDS_SETUP=true
    fi
else
    echo "📝 Creating .env file from template"
    cp .env.example .env
    NEEDS_SETUP=true
fi

if [ "$NEEDS_SETUP" = true ]; then
    # TMDB API Key Setup
    if [ "$TMDB_CONFIGURED" = false ]; then
        echo
        echo "🔑 TMDB API Key Setup"
        echo "---------------------"
        echo "You need a TMDB API key to search for movies."
        echo "Get one free at: https://www.themoviedb.org/settings/api"
        echo
        
        read -p "Enter your TMDB API key (32 character hex string): " TMDB_KEY
        
        if validate_tmdb_key "$TMDB_KEY"; then
            # Update the .env file
            if [[ "$OSTYPE" == "darwin"* ]]; then
                # macOS
                sed -i '' "s/TMDB_API_KEY=.*/TMDB_API_KEY=$TMDB_KEY/" .env
            else
                # Linux
                sed -i "s/TMDB_API_KEY=.*/TMDB_API_KEY=$TMDB_KEY/" .env
            fi
            echo "✅ TMDB API key configured successfully"
        else
            echo "❌ Invalid API key format. Expected 32 character hexadecimal string."
            echo "   Example: a1b2c3d4e5f6789012345678901234ab"
            exit 1
        fi
    fi
    
    # OMDb API Key Setup (Optional)
    if [ "$OMDB_CONFIGURED" = false ]; then
        echo
        echo "🍅 OMDb API Key Setup (Optional)"
        echo "-------------------------------"
        echo "OMDb API key enables Rotten Tomatoes ratings on movie cards."
        echo "Get one free at: http://www.omdbapi.com/apikey.aspx"
        echo "You can skip this and configure it later if you want."
        echo
        
        read -p "Enter your OMDb API key (8 character hex string) or press Enter to skip: " OMDB_KEY
        
        if [ -n "$OMDB_KEY" ]; then
            if validate_omdb_key "$OMDB_KEY"; then
                # Update the .env file
                if [[ "$OSTYPE" == "darwin"* ]]; then
                    # macOS
                    sed -i '' "s/OMDB_API_KEY=.*/OMDB_API_KEY=$OMDB_KEY/" .env
                else
                    # Linux
                    sed -i "s/OMDB_API_KEY=.*/OMDB_API_KEY=$OMDB_KEY/" .env
                fi
                echo "✅ OMDb API key configured successfully"
            else
                echo "❌ Invalid API key format. Expected 8 character hexadecimal string."
                echo "   Example: a1b2c3d4"
                echo "   Skipping OMDb configuration - you can set it up later in .env"
            fi
        else
            echo "⏭️  Skipping OMDb API key setup"
        fi
    fi
    
    # Trakt.tv API Setup (Optional)
    if [ "$TRAKT_CONFIGURED" = false ]; then
        echo
        echo "🎬 Trakt.tv API Setup (Optional)"
        echo "-------------------------------"
        echo "Trakt.tv provides better movie recommendations than TMDB."
        echo "Create an OAuth app at: https://trakt.tv/oauth/applications"
        echo "You can skip this and use TMDB recommendations instead."
        echo
        
        read -p "Enter your Trakt.tv Client ID or press Enter to skip: " TRAKT_CLIENT_ID
        
        if [ -n "$TRAKT_CLIENT_ID" ]; then
            read -p "Enter your Trakt.tv Client Secret: " TRAKT_CLIENT_SECRET
            
            if [ -n "$TRAKT_CLIENT_SECRET" ]; then
                # Update the .env file
                if [[ "$OSTYPE" == "darwin"* ]]; then
                    # macOS
                    sed -i '' "s/TRAKT_CLIENT_ID=.*/TRAKT_CLIENT_ID=$TRAKT_CLIENT_ID/" .env
                    sed -i '' "s/TRAKT_CLIENT_SECRET=.*/TRAKT_CLIENT_SECRET=$TRAKT_CLIENT_SECRET/" .env
                else
                    # Linux
                    sed -i "s/TRAKT_CLIENT_ID=.*/TRAKT_CLIENT_ID=$TRAKT_CLIENT_ID/" .env
                    sed -i "s/TRAKT_CLIENT_SECRET=.*/TRAKT_CLIENT_SECRET=$TRAKT_CLIENT_SECRET/" .env
                fi
                echo "✅ Trakt.tv API configured successfully"
                echo "   Your app will now use Trakt for better movie recommendations!"
            else
                echo "❌ Client Secret required when providing Client ID"
                echo "   Skipping Trakt configuration - you can set it up later in .env"
            fi
        else
            echo "⏭️  Skipping Trakt.tv API setup - will use TMDB recommendations"
        fi
    fi
    
    # Jackett API Key Setup (Optional)
    if [ "$JACKETT_CONFIGURED" = false ]; then
        echo
        echo "🔍 Jackett API Key Setup (Optional)"
        echo "----------------------------------"
        echo "Jackett enables admin users to search private torrent trackers."
        echo "Install Jackett: https://github.com/Jackett/Jackett"
        echo "You can skip this and configure it later if you want."
        echo
        
        read -p "Enter your Jackett API key or press Enter to skip: " JACKETT_KEY
        
        if [ -n "$JACKETT_KEY" ]; then
            # Update the .env file
            if [[ "$OSTYPE" == "darwin"* ]]; then
                # macOS
                sed -i '' "s/JACKETT_API_KEY=.*/JACKETT_API_KEY=$JACKETT_KEY/" .env
            else
                # Linux
                sed -i "s/JACKETT_API_KEY=.*/JACKETT_API_KEY=$JACKETT_KEY/" .env
            fi
            echo "✅ Jackett API key configured successfully"
            
            # Also prompt for Jackett URL
            echo
            echo "For Docker deployment, use: http://plex-request-jackett:9117"
            echo "For local development, use: http://localhost:9117"
            read -p "Enter your Jackett URL (default: http://plex-request-jackett:9117): " JACKETT_URL
            JACKETT_URL=${JACKETT_URL:-http://plex-request-jackett:9117}
            
            if [[ "$OSTYPE" == "darwin"* ]]; then
                # macOS
                sed -i '' "s|JACKETT_URL=.*|JACKETT_URL=$JACKETT_URL|" .env
            else
                # Linux
                sed -i "s|JACKETT_URL=.*|JACKETT_URL=$JACKETT_URL|" .env
            fi
            echo "✅ Jackett URL configured: $JACKETT_URL"
        else
            echo "⏭️  Skipping Jackett API key setup"
        fi
    fi
fi

# Generate secure passwords if needed
echo
echo "🔐 Security Configuration"
echo "-----------------------"

# Check if POSTGRES_PASSWORD needs to be set
if ! grep -q "^POSTGRES_PASSWORD=" .env || grep -q "POSTGRES_PASSWORD=your_secure_database_password_here" .env; then
    echo "Generating secure database password..."
    POSTGRES_PASSWORD=$(openssl rand -base64 32)
    
    if [[ "$OSTYPE" == "darwin"* ]]; then
        # macOS
        sed -i '' "s/POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$POSTGRES_PASSWORD/" .env
    else
        # Linux
        sed -i "s/POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$POSTGRES_PASSWORD/" .env
    fi
    echo "✅ Database password generated and configured"
else
    echo "✅ Database password already configured"
fi

# Check if JWT_SECRET needs to be set
if ! grep -q "^JWT_SECRET=" .env || grep -q "JWT_SECRET=your_jwt_secret_here" .env; then
    echo "Generating secure JWT secret..."
    JWT_SECRET=$(openssl rand -base64 32)
    
    if [[ "$OSTYPE" == "darwin"* ]]; then
        # macOS
        sed -i '' "s/JWT_SECRET=.*/JWT_SECRET=$JWT_SECRET/" .env
    else
        # Linux
        sed -i "s/JWT_SECRET=.*/JWT_SECRET=$JWT_SECRET/" .env
    fi
    echo "✅ JWT secret generated and configured"
else
    echo "✅ JWT secret already configured"
fi

echo
echo "🚀 Environment Ready!"
echo "===================="
echo "Your .env file is configured. To deploy the application:"
echo
echo "1. Start services:     docker-compose up -d"
echo "2. Check status:       docker-compose ps"
echo "3. View logs:          docker-compose logs -f"
echo "4. Access frontend:    http://localhost:3000"
echo "5. Access backend:     http://localhost:3001"
echo
echo "To stop: docker-compose down"
echo

# Make the file non-readable by others for security
chmod 600 .env

echo "🔒 .env file permissions set to 600 (owner read/write only)"
echo "✅ Setup complete!"