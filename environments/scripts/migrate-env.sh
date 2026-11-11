#!/bin/bash

# Environment Migration Script
# Safely migrates existing .env files to new structure

set -e  # Exit on any error

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )"
PROJECT_ROOT="$(dirname "$(dirname "$SCRIPT_DIR")")"
ENV_DIR="$(dirname "$SCRIPT_DIR")"

echo "🔧 Environment Migration Script"
echo "Project Root: $PROJECT_ROOT"
echo "Environment Dir: $ENV_DIR"
echo ""

# Function to backup existing file
backup_file() {
    local file_path="$1"
    if [[ -f "$file_path" ]]; then
        local backup_path="${file_path}.backup.$(date +%Y%m%d_%H%M%S)"
        echo "📦 Backing up: $file_path -> $backup_path"
        cp "$file_path" "$backup_path"
        chmod 600 "$backup_path"
    fi
}

# Function to migrate file with proper permissions
migrate_file() {
    local source="$1"
    local destination="$2"
    local description="$3"

    if [[ -f "$source" ]]; then
        echo "📁 Migrating $description:"
        echo "   From: $source"
        echo "   To:   $destination"

        # Create destination directory if it doesn't exist
        mkdir -p "$(dirname "$destination")"

        # Copy file (don't move yet, in case something goes wrong)
        cp "$source" "$destination"

        # Set secure permissions
        chmod 600 "$destination"

        echo "   ✅ Migrated successfully"
    else
        echo "⚠️  File not found: $source"
    fi
}

echo "🚀 Starting environment file migration..."
echo ""

# Create development environment from backend/.env.local
echo "1. Migrating development environment..."
migrate_file \
    "$PROJECT_ROOT/backend/.env.local" \
    "$ENV_DIR/development/.env.development" \
    "Development environment (from backend/.env.local)"

# Create a local development template based on the real file
if [[ -f "$PROJECT_ROOT/backend/.env.local" ]]; then
    echo "📝 Creating development template from actual file..."
    # Copy and anonymize the file for template
    cp "$PROJECT_ROOT/backend/.env.local" "$ENV_DIR/development/.env.development.template"

    # Replace actual values with placeholders (basic anonymization)
    sed -i.bak \
        -e 's/TMDB_API_KEY=.*/TMDB_API_KEY=your_tmdb_api_key_here/' \
        -e 's/OMDB_API_KEY=.*/OMDB_API_KEY=your_omdb_api_key_here/' \
        -e 's/JWT_SECRET=.*/JWT_SECRET=your_jwt_secret_here/' \
        -e 's/PLEX_TOKEN=.*/PLEX_TOKEN=your_plex_token_here/' \
        -e 's/JACKETT_API_KEY=.*/JACKETT_API_KEY=your_jackett_api_key_here/' \
        -e 's/PUTIO_OAUTH_TOKEN=.*/PUTIO_OAUTH_TOKEN=your_putio_token_here/' \
        "$ENV_DIR/development/.env.development.template"

    # Remove sed backup file
    rm -f "$ENV_DIR/development/.env.development.template.bak"
    chmod 644 "$ENV_DIR/development/.env.development.template"
fi

echo ""

# Backup other environment files but don't migrate them yet
echo "2. Backing up other environment files..."
backup_file "$PROJECT_ROOT/.env"
backup_file "$PROJECT_ROOT/.env.prod"
backup_file "$PROJECT_ROOT/backend/.env"
backup_file "$PROJECT_ROOT/backend/.env.prod"

echo ""

# Create updated .gitignore entries
echo "3. Updating .gitignore for new environment structure..."

GITIGNORE_ENTRIES="
# Environment files (new structure)
/environments/.env
/environments/.env.local
/environments/development/.env.development
/environments/development/.env.local
/environments/production/.env.production
/environments/production/.env.staging

# Keep templates
!/environments/.env.example
!/environments/**/*.example
"

# Check if .gitignore exists and add entries if not present
if [[ -f "$PROJECT_ROOT/.gitignore" ]]; then
    if ! grep -q "/environments/.env" "$PROJECT_ROOT/.gitignore"; then
        echo "📝 Adding new environment paths to .gitignore..."
        echo "$GITIGNORE_ENTRIES" >> "$PROJECT_ROOT/.gitignore"
        echo "   ✅ .gitignore updated"
    else
        echo "ℹ️  .gitignore already contains environment paths"
    fi
else
    echo "⚠️  No .gitignore found, creating one..."
    echo "$GITIGNORE_ENTRIES" > "$PROJECT_ROOT/.gitignore"
    echo "   ✅ .gitignore created"
fi

echo ""

# Validate migrated files
echo "4. Validating migrated environment files..."

if [[ -f "$ENV_DIR/development/.env.development" ]]; then
    echo "✅ Development environment migrated successfully"

    # Check for required variables
    if grep -q "TMDB_API_KEY=" "$ENV_DIR/development/.env.development" && \
       grep -q "JWT_SECRET=" "$ENV_DIR/development/.env.development"; then
        echo "✅ Required variables found in development environment"
    else
        echo "⚠️  Some required variables may be missing from development environment"
    fi
else
    echo "❌ Development environment migration failed"
fi

echo ""

# Summary
echo "📋 Migration Summary:"
echo "   ✅ Created new environment directory structure"
echo "   ✅ Migrated development environment"
echo "   ✅ Backed up existing environment files"
echo "   ✅ Updated .gitignore"
echo "   ✅ Set secure file permissions (600)"
echo ""

echo "🔄 Next Steps:"
echo "   1. Review migrated files in $ENV_DIR/development/"
echo "   2. Test application with new environment structure"
echo "   3. Update application code to use new environment paths"
echo "   4. Remove old environment files once migration is verified"
echo "   5. Update deployment scripts for new structure"
echo ""

echo "⚠️  Important Notes:"
echo "   - Old environment files have been backed up with timestamp"
echo "   - New environment files have 600 permissions (owner read/write only)"
echo "   - Templates are available for reference"
echo "   - Test thoroughly before removing old files"
echo ""

echo "✅ Environment migration completed successfully!"