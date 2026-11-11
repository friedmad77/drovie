# Git Workflow Guide

This document outlines the Git workflow and branching strategy for the Plex Request project.

## Branching Strategy

### Main Branches
- **`main`** - Production-ready code. All releases are tagged from this branch.
- **`develop`** - Integration branch for features. All feature branches merge here first.

### Supporting Branches
- **`feature/*`** - New features and enhancements
- **`hotfix/*`** - Critical bug fixes for production
- **`release/*`** - Preparation for new releases

## Workflow Process

### Feature Development
1. Create feature branch from `develop`:
   ```bash
   git checkout develop
   git pull origin develop
   git checkout -b feature/your-feature-name
   ```

2. Develop your feature with meaningful commits:
   ```bash
   git add .
   git commit -m "Add movie search functionality"
   ```

3. Push feature branch and create pull request:
   ```bash
   git push -u origin feature/your-feature-name
   ```

4. After review, merge into `develop` and delete feature branch

### Hotfix Process
1. Create hotfix branch from `main`:
   ```bash
   git checkout main
   git pull origin main
   git checkout -b hotfix/critical-bug-fix
   ```

2. Fix the issue and commit:
   ```bash
   git add .
   git commit -m "Fix critical security vulnerability"
   ```

3. Merge into both `main` and `develop`:
   ```bash
   git checkout main
   git merge hotfix/critical-bug-fix
   git checkout develop
   git merge hotfix/critical-bug-fix
   ```

### Release Process
1. Create release branch from `develop`:
   ```bash
   git checkout develop
   git checkout -b release/v1.0.0
   ```

2. Finalize release (version bumps, changelog):
   ```bash
   git add .
   git commit -m "Prepare release v1.0.0"
   ```

3. Merge into `main` and tag:
   ```bash
   git checkout main
   git merge release/v1.0.0
   git tag -a v1.0.0 -m "Release version 1.0.0"
   git push origin main --tags
   ```

## Commit Message Guidelines

### Format
```
type(scope): description

[optional body]

[optional footer]
```

### Types
- **feat**: New feature
- **fix**: Bug fix
- **docs**: Documentation changes
- **style**: Formatting changes
- **refactor**: Code refactoring
- **test**: Adding or modifying tests
- **chore**: Maintenance tasks

### Examples
```
feat(admin): add request approval functionality
fix(search): resolve movie poster loading issue
docs(readme): update installation instructions
style(components): format code with prettier
```

## Pre-commit Hooks

The project includes pre-commit hooks that automatically run:
- ESLint for code quality
- TypeScript type checking

These hooks ensure code quality before commits are allowed.

## Pull Request Guidelines

### Requirements
- [ ] Code passes all pre-commit hooks
- [ ] Feature has been tested locally
- [ ] Documentation updated if needed
- [ ] No merge conflicts with target branch

### Review Process
1. Create PR with descriptive title and description
2. Assign appropriate reviewers
3. Address review feedback
4. Ensure all CI checks pass
5. Squash and merge when approved

## Git Best Practices

### Do
- Use descriptive commit messages
- Keep commits small and focused
- Rebase feature branches before merging
- Use pull requests for code review
- Delete merged branches

### Don't
- Commit directly to `main` or `develop`
- Force push to shared branches
- Commit large binary files
- Mix unrelated changes in one commit
- Ignore pre-commit hook failures

## Emergency Procedures

### Reverting Changes
```bash
# Revert specific commit
git revert <commit-hash>

# Revert merge commit
git revert -m 1 <merge-commit-hash>
```

### Rolling Back Release
```bash
# Create hotfix to rollback
git checkout main
git checkout -b hotfix/rollback-v1.0.1
git revert <problematic-commit>
git checkout main
git merge hotfix/rollback-v1.0.1
git tag -a v1.0.2 -m "Rollback v1.0.1"
```