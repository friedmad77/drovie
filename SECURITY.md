# Security Policy

## Reporting a Vulnerability

Please report security problems privately, not in a public issue, pull request or discussion.

**Use GitHub's private vulnerability reporting:** open the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainers can see the report.

Please include:

- What the problem is and what an attacker could do with it
- Steps to reproduce, or a proof of concept
- The version or commit you tested, and how it was deployed

What to expect:

- An acknowledgement within 7 days
- A fix or a plan within 30 days for confirmed issues, sooner for serious ones
- Credit in the release notes if you'd like it

Please give us a reasonable chance to ship a fix before you disclose publicly.

## Security Best Practices for Contributors

### Environment Variables & Secrets

**NEVER commit secrets to the repository.** This includes:

- API keys (TMDB, OMDb, Jackett, Plex, Put.io, Trakt, Fanart.tv)
- JWT secrets
- Database passwords
- OAuth tokens
- Personal access tokens

### Setting Up Your Development Environment

1. Copy the example environment files:
   ```bash
   cp environments/.env.example .env
   cp backend/.env.example backend/.env
   ```

2. Fill in your own API keys (get them from the respective services)

3. Generate secure secrets:
   ```bash
   # Generate JWT secret
   openssl rand -base64 32

   # Generate database password
   openssl rand -base64 32
   ```

4. Set proper file permissions:
   ```bash
   chmod 600 .env backend/.env
   ```

### Files That Should NEVER Be Committed

The following files contain secrets and are gitignored:

- `.env` (root)
- `.env.prod`
- `backend/.env`
- `backend/.env.local`
- `backend/.env.prod`
- `environments/.env.prod`
- `environments/development/.env.development`
- `environments/development/.env.local`
- `environments/production/.env.production`
- `local-db-backup-*.sql`
- `.claude/settings.local.json`

### Pre-Commit Checklist

Before committing, verify:

- [ ] No API keys or tokens in your changes
- [ ] No hardcoded passwords
- [ ] No personal server URLs or IP addresses
- [ ] No database connection strings with real credentials
- [ ] Environment files are gitignored

### If You Accidentally Commit Secrets

1. **Immediately rotate all exposed credentials**
2. Remove the secret from your code
3. Use `BFG Repo-Cleaner` or `git filter-branch` to purge from history
4. Force push the cleaned history
5. Notify maintainers if this affects shared infrastructure

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| Latest  | :white_check_mark: |

## Security Features

This application implements several security measures:

- **JWT Authentication**: Secure token-based authentication
- **Password Hashing**: bcrypt for secure password storage
- **Rate Limiting**: Protection against brute force attacks
- **Input Validation**: Sanitization of user inputs
- **CORS Configuration**: Restricted cross-origin requests
- **Audit Logging**: Comprehensive tracking of user actions
- **Environment Isolation**: Separate dev/prod configurations

## Dependencies

We regularly update dependencies to patch security vulnerabilities. Run `npm audit` to check for known vulnerabilities in dependencies.
