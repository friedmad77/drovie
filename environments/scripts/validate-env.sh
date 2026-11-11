#!/bin/bash

# Environment Validation Script
# Validates environment configuration files

set -e  # Exit on any error

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )"
ENV_DIR="$(dirname "$SCRIPT_DIR")"

echo "🔍 Environment Validation Script"
echo ""

# Required variables for all environments
REQUIRED_VARS=(
    "TMDB_API_KEY"
    "JWT_SECRET"
    "DB_HOST"
    "DB_NAME"
    "DB_USER"
    "DB_PASSWORD"
)

# Optional but recommended variables
RECOMMENDED_VARS=(
    "OMDB_API_KEY"
    "JACKETT_URL"
    "JACKETT_API_KEY"
    "PLEX_SERVER_URL"
    "PLEX_TOKEN"
)

# Function to validate environment file
validate_env_file() {
    local env_file="$1"
    local env_name="$2"

    echo "🔧 Validating $env_name environment: $env_file"

    if [[ ! -f "$env_file" ]]; then
        echo "❌ Environment file not found: $env_file"
        return 1
    fi

    # Check file permissions
    local perms=$(stat -f "%Lp" "$env_file" 2>/dev/null || stat -c "%a" "$env_file" 2>/dev/null)
    if [[ "$perms" != "600" ]]; then
        echo "⚠️  File permissions should be 600 (currently $perms)"
        echo "   Fix with: chmod 600 $env_file"
    else
        echo "✅ File permissions are secure (600)"
    fi

    # Source the environment file for validation
    set -a  # Mark variables for export
    source "$env_file"
    set +a  # Unmark variables for export

    # Check required variables
    echo "📋 Checking required variables..."
    local missing_required=()
    for var in "${REQUIRED_VARS[@]}"; do
        if [[ -z "${!var}" ]] || [[ "${!var}" == *"your_"* ]] || [[ "${!var}" == *"REPLACE_WITH"* ]]; then
            missing_required+=("$var")
            echo "   ❌ $var: missing or placeholder value"
        else
            echo "   ✅ $var: configured"
        fi
    done

    # Check recommended variables
    echo "📋 Checking recommended variables..."
    local missing_recommended=()
    for var in "${RECOMMENDED_VARS[@]}"; do
        if [[ -z "${!var}" ]] || [[ "${!var}" == *"your_"* ]] || [[ "${!var}" == *"REPLACE_WITH"* ]]; then
            missing_recommended+=("$var")
            echo "   ⚠️  $var: missing or placeholder value (optional)"
        else
            echo "   ✅ $var: configured"
        fi
    done

    # Validate specific configurations
    echo "🔧 Validating configuration specifics..."

    # JWT Secret validation
    if [[ -n "$JWT_SECRET" ]] && [[ "$JWT_SECRET" != *"your_"* ]]; then
        local jwt_length=${#JWT_SECRET}
        if [[ $jwt_length -lt 32 ]]; then
            echo "   ⚠️  JWT_SECRET should be at least 32 characters (currently $jwt_length)"
        else
            echo "   ✅ JWT_SECRET length is secure ($jwt_length characters)"
        fi
    fi

    # Database configuration validation
    if [[ -n "$DB_HOST" ]] && [[ "$DB_HOST" != *"your_"* ]]; then
        echo "   ✅ Database host configured: $DB_HOST"

        # Environment-specific database host validation
        if [[ "$env_name" == "production" ]] && [[ "$DB_HOST" != "postgres-prod" ]]; then
            echo "   ⚠️  Production DB_HOST should be 'postgres-prod' for Docker"
        elif [[ "$env_name" == "development" ]] && [[ "$DB_HOST" != "localhost" ]]; then
            echo "   ⚠️  Development DB_HOST should typically be 'localhost'"
        fi
    fi

    # Jackett URL validation
    if [[ -n "$JACKETT_URL" ]] && [[ "$JACKETT_URL" != *"your_"* ]]; then
        if [[ "$env_name" == "production" ]] && [[ "$JACKETT_URL" != *"plex-request-jackett"* ]]; then
            echo "   ⚠️  Production JACKETT_URL should use Docker internal networking"
        fi
    fi

    # Summary
    echo ""
    if [[ ${#missing_required[@]} -eq 0 ]]; then
        echo "✅ All required variables are configured for $env_name"
    else
        echo "❌ Missing required variables for $env_name: ${missing_required[*]}"
    fi

    if [[ ${#missing_recommended[@]} -gt 0 ]]; then
        echo "ℹ️  Missing recommended variables for $env_name: ${missing_recommended[*]}"
    fi

    echo ""
    return 0
}

# Function to test database connection
test_database_connection() {
    local env_file="$1"
    local env_name="$2"

    echo "🔌 Testing database connection for $env_name..."

    # Source environment file
    set -a
    source "$env_file"
    set +a

    if [[ -z "$DB_HOST" ]] || [[ -z "$DB_NAME" ]] || [[ -z "$DB_USER" ]]; then
        echo "❌ Database configuration incomplete"
        return 1
    fi

    # Try to connect to database (if PostgreSQL client is available)
    if command -v psql >/dev/null 2>&1; then
        echo "   Testing connection to $DB_HOST:$DB_PORT/$DB_NAME as $DB_USER..."

        # Set password from environment
        export PGPASSWORD="$DB_PASSWORD"

        if timeout 5 psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c '\q' >/dev/null 2>&1; then
            echo "   ✅ Database connection successful"
        else
            echo "   ⚠️  Database connection failed (server may not be running)"
        fi

        unset PGPASSWORD
    else
        echo "   ℹ️  PostgreSQL client not available, skipping connection test"
    fi

    echo ""
}

# Main validation process
echo "🚀 Starting environment validation..."
echo ""

# Validate development environment
if [[ -f "$ENV_DIR/development/.env.development" ]]; then
    validate_env_file "$ENV_DIR/development/.env.development" "development"
    test_database_connection "$ENV_DIR/development/.env.development" "development"
else
    echo "⚠️  Development environment not found: $ENV_DIR/development/.env.development"
    echo ""
fi

# Validate production environment (if it exists)
if [[ -f "$ENV_DIR/production/.env.production" ]]; then
    validate_env_file "$ENV_DIR/production/.env.production" "production"
    # Skip database test for production unless explicitly requested
else
    echo "ℹ️  Production environment not found (expected for development setup)"
    echo ""
fi

# Check for old environment files
echo "🔍 Checking for old environment files that should be migrated..."
OLD_ENV_FILES=(
    "../../.env"
    "../../.env.prod"
    "../../backend/.env"
    "../../backend/.env.local"
    "../../backend/.env.prod"
)

found_old_files=false
for old_file in "${OLD_ENV_FILES[@]}"; do
    if [[ -f "$SCRIPT_DIR/$old_file" ]]; then
        echo "⚠️  Old environment file found: $old_file"
        found_old_files=true
    fi
done

if [[ "$found_old_files" == true ]]; then
    echo "💡 Consider running the migration script: ./migrate-env.sh"
else
    echo "✅ No old environment files found"
fi

echo ""

# Final recommendations
echo "💡 Recommendations:"
echo "   1. Ensure all required variables are set with real values"
echo "   2. Use strong, unique secrets for JWT_SECRET and database passwords"
echo "   3. Generate secrets with: openssl rand -base64 32"
echo "   4. Set file permissions to 600 for all .env files"
echo "   5. Never commit .env files with real secrets to version control"
echo "   6. Test application startup after configuration changes"
echo ""

echo "✅ Environment validation completed!"