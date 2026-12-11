import { GluegunToolbox } from 'gluegun';
import { execFileSync, spawnSync } from 'child_process';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// GitHub repository names may only contain ASCII letters, digits, '.', '-' and '_'
const GITHUB_REPO_NAME = /^[A-Za-z0-9._-]+$/;

// Run commands without a shell so the project name is always passed as a single argument
const run = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const succeeds = (command: string, args: string[]) => spawnSync(command, args, { stdio: 'ignore' }).status === 0;

const repoExists = (repoName: string): boolean => succeeds('gh', ['repo', 'view', repoName]);

const hasDeleteRepoScope = (): boolean => {
  const result = spawnSync('gh', ['auth', 'status', '-h', 'github.com'], { encoding: 'utf8' });
  return `${result.stdout}${result.stderr}`.includes('delete_repo');
};

export const publishToGitHub = async (toolbox: GluegunToolbox, projectName: string): Promise<string | null> => {
  const {
    print: { info, error }
  } = toolbox;

  try {
    if (!GITHUB_REPO_NAME.test(projectName) || projectName === '.' || projectName === '..') {
      error(`\n"${projectName}" is not a valid GitHub repository name.`);
      info('Repository names may only contain letters, numbers, ".", "-" and "_".');
      return null;
    }

    // Check if gh CLI is installed
    if (!succeeds('gh', ['--version'])) {
      error('\nGitHub CLI (gh) is not installed.');
      info('Please install it from: https://cli.github.com/');
      info('Then run: gh auth login');
      return null;
    }

    // Check if user is authenticated
    if (!succeeds('gh', ['auth', 'status', '-h', 'github.com'])) {
      error('\nYou are not authenticated with GitHub CLI.');
      info('Please run: gh auth login');
      return null;
    }

    // Check if repository already exists
    if (repoExists(projectName)) {
      const response = await toolbox.prompt.ask({
        type: 'confirm',
        name: 'deleteRepo',
        message: `Repository "${projectName}" already exists and has content. Would you like to delete it?`
      });

      if (!response.deleteRepo) {
        info('\nPublication cancelled.');
        return null;
      }

      // Only deleting a repository needs the delete_repo scope
      if (!hasDeleteRepoScope()) {
        error('\nMissing required GitHub permissions to delete the existing repository.');
        info('Please run the following command to grant delete repository permissions:');
        info('  gh auth refresh -h github.com -s delete_repo');
        return null;
      }

      info('\nDeleting existing repository...');
      if (!succeeds('gh', ['repo', 'delete', projectName, '--yes'])) {
        error('\nFailed to delete existing repository. Please try again later or use a different name.');
        return null;
      }
      info('\nExisting repository deleted.');

      // Wait and verify deletion
      info('Waiting for GitHub to process deletion...');
      let attempts = 0;
      const maxAttempts = 5;

      while (attempts < maxAttempts) {
        await sleep(2000);
        if (!repoExists(projectName)) {
          break;
        }
        attempts++;
        if (attempts < maxAttempts) {
          info(`Still waiting for deletion to process... (attempt ${attempts + 1}/${maxAttempts})`);
        }
      }

      if (repoExists(projectName)) {
        error('\nFailed to delete existing repository. Please try again later or use a different name.');
        return null;
      }
    }

    // Ask user if they want the repository to be public or private
    const visibilityResponse = await toolbox.prompt.ask({
      type: 'select',
      name: 'visibility',
      message: 'Would you like the repository to be public or private?',
      choices: ['public', 'private']
    });
    const visibility = visibilityResponse.visibility === 'public' ? '--public' : '--private';

    // Handle an existing "origin" remote before creating the repository
    if (succeeds('git', ['remote', 'get-url', 'origin'])) {
      const response = await toolbox.prompt.ask({
        type: 'confirm',
        name: 'overwriteRemote',
        message: 'A remote "origin" is already configured. Would you like to overwrite it?'
      });

      if (!response.overwriteRemote) {
        info('\nKeeping existing remote configuration.');
        return null;
      }

      run('git', ['remote', 'remove', 'origin']);
    }

    // Create the repository, add it as "origin" and push. gh supplies credentials for the push
    // itself, so no token is ever written to the project's git config.
    info('\nCreating new repository and pushing code...');
    try {
      run('gh', ['repo', 'create', projectName, visibility, '--source', '.', '--remote', 'origin', '--push']);
    } catch (e) {
      error(`\nFailed to create and push the new repository. ${e instanceof Error ? e.message : ''}`);
      return null;
    }

    // Get the repository URL
    return run('gh', ['repo', 'view', '--json', 'url', '-q', '.url']);
  } catch (err) {
    error('\nFailed to publish to GitHub.');
    if (err instanceof Error) {
      error(err.message);
    }
    return null;
  }
};
