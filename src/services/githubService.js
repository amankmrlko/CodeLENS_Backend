// src/services/githubService.js
import simpleGit from "simple-git";
import path from "path";
import fs from "fs-extra";

const CACHE_DIR = path.resolve("repo-cache");
const CACHE_EXPIRY = 24 * 60 * 60 * 1000; // 24 hours

// Log token status on service load (without exposing the actual token)
const checkToken = () => {
  const token = process.env.GITHUB_TOKEN;
  if (token) {
    console.log(`✓ GitHub token loaded (${token.substring(0, 7)}...)`);
  } else {
    console.log("⚠️  No GitHub token found - private repos won't work");
  }
};
checkToken();

// Ensure cache directory exists
fs.ensureDirSync(CACHE_DIR);

/**
 * Verify GitHub token is valid
 */
export const verifyGithubToken = async () => {
  // Read token fresh each time instead of using cached value
  const token = process.env.GITHUB_TOKEN;

  if (!token) {
    return {
      valid: false,
      message: "No GitHub token configured",
    };
  }

  try {
    const axios = (await import("axios")).default;
    const response = await axios.get("https://api.github.com/user", {
      headers: {
        Authorization: `token ${token}`,
        Accept: "application/vnd.github.v3+json",
      },
      timeout: 5000,
    });

    return {
      valid: true,
      user: response.data.login,
      scopes: response.headers["x-oauth-scopes"]?.split(", ") || [],
    };
  } catch (error) {
    return {
      valid: false,
      message:
        error.response?.status === 401
          ? "Invalid or expired token"
          : `Token verification failed: ${error.message}`,
    };
  }
};

/**
 * Get authenticated GitHub URL with token
 */
const getAuthenticatedUrl = (repoUrl) => {
  // Read token fresh each time
  const token = process.env.GITHUB_TOKEN;
  if (!token) return repoUrl;

  // Convert https://github.com/user/repo to https://TOKEN@github.com/user/repo
  const url = new URL(repoUrl);
  url.username = token;
  return url.toString();
};

/**
 * Validate GitHub repository URL
 */
export const validateRepoUrl = (repoUrl) => {
  const githubPattern =
    /^https?:\/\/(www\.)?github\.com\/[\w-]+\/[\w.-]+(.git)?$/;
  return githubPattern.test(repoUrl);
};

/**
 * Extract repository name from URL
 */
export const getRepoName = (repoUrl) => {
  return repoUrl.split("/").slice(-2).join("_").replace(".git", "");
};

/**
 * Get local path for repository
 */
export const getRepoPath = (repoUrl) => {
  const repoName = getRepoName(repoUrl);
  return path.join(CACHE_DIR, repoName);
};

/**
 * Check if cached repo is still fresh
 */
const isCacheFresh = (repoPath) => {
  try {
    const metaPath = path.join(repoPath, ".cache-meta.json");
    if (!fs.existsSync(metaPath)) return false;

    const meta = fs.readJsonSync(metaPath);
    const age = Date.now() - meta.lastUpdated;
    return age < CACHE_EXPIRY;
  } catch {
    return false;
  }
};

/**
 * Update cache metadata
 */
const updateCacheMeta = (repoPath, repoUrl) => {
  const metaPath = path.join(repoPath, ".cache-meta.json");
  fs.writeJsonSync(metaPath, {
    repoUrl,
    lastUpdated: Date.now(),
    path: repoPath,
  });
};

/**
 * Clone or update a GitHub repository
 */
export const cloneOrUpdateRepo = async (repoUrl) => {
  const repoPath = getRepoPath(repoUrl);
  const git = simpleGit();
  const authenticatedUrl = getAuthenticatedUrl(repoUrl);

  try {
    if (fs.existsSync(repoPath)) {
      // Check if cache is fresh
      if (isCacheFresh(repoPath)) {
        console.log("✓ Using cached repository (fresh)");
        return repoPath;
      }

      // Try to pull latest changes
      console.log("🔄 Updating repository...");
      try {
        await git.cwd(repoPath).pull();
        updateCacheMeta(repoPath, repoUrl);
        console.log("✓ Repository updated successfully");
        return repoPath;
      } catch (pullError) {
        // If pull fails, delete and re-clone
        console.log("⚠️  Pull failed, re-cloning repository...");
        fs.removeSync(repoPath);
      }
    }

    // Clone repository with authentication
    console.log("📦 Cloning repository...");
    await git.clone(authenticatedUrl, repoPath, {
      "--depth": 1,
      "--single-branch": null,
      "--no-tags": null,
    });

    updateCacheMeta(repoPath, repoUrl);
    console.log("✓ Repository cloned successfully");
    return repoPath;
  } catch (error) {
    // Clean up on failure
    if (fs.existsSync(repoPath)) {
      fs.removeSync(repoPath);
    }

    // Provide better error messages
    if (error.message.includes("not found") || error.message.includes("404")) {
      throw new Error(
        "Repository not found. Check if URL is correct and you have access."
      );
    }
    if (
      error.message.includes("Authentication") ||
      error.message.includes("403") ||
      error.message.includes("401")
    ) {
      const token = process.env.GITHUB_TOKEN;
      const hint = token
        ? "Your GitHub token may be invalid or expired."
        : "Private repository requires GITHUB_TOKEN in .env file.";
      throw new Error(`GitHub authentication failed. ${hint}`);
    }
    if (error.message.includes("timeout")) {
      throw new Error(
        "GitHub clone timeout. Repository may be too large or network is slow."
      );
    }
    throw new Error(`Failed to clone repository: ${error.message}`);
  }
};

/**
 * Get cache statistics
 */
export const getCacheStats = () => {
  if (!fs.existsSync(CACHE_DIR)) return null;

  const repos = fs
    .readdirSync(CACHE_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());

  let totalSize = 0;
  const repoDetails = repos.map((repo) => {
    const repoPath = path.join(CACHE_DIR, repo.name);
    const metaPath = path.join(repoPath, ".cache-meta.json");

    let meta = null;
    if (fs.existsSync(metaPath)) {
      meta = fs.readJsonSync(metaPath);
    }

    const size = getDirectorySize(repoPath);
    totalSize += size;

    return {
      name: repo.name,
      path: repoPath,
      size,
      lastUpdated: meta?.lastUpdated || null,
      fresh: isCacheFresh(repoPath),
    };
  });

  return {
    totalRepos: repos.length,
    totalSize,
    repositories: repoDetails,
  };
};

/**
 * Clear cache (all or specific repo)
 */
export const clearCache = (repoUrl = null) => {
  if (repoUrl) {
    const repoPath = getRepoPath(repoUrl);
    if (fs.existsSync(repoPath)) {
      fs.removeSync(repoPath);
      console.log(`✓ Cleared cache for ${getRepoName(repoUrl)}`);
    }
  } else {
    fs.emptyDirSync(CACHE_DIR);
    console.log("✓ Cleared all cached repositories");
  }
};

/**
 * Helper: Calculate directory size recursively
 */
const getDirectorySize = (dirPath) => {
  let size = 0;
  try {
    const files = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const file of files) {
      const filePath = path.join(dirPath, file.name);
      if (file.isDirectory()) {
        size += getDirectorySize(filePath);
      } else {
        const stats = fs.statSync(filePath);
        size += stats.size;
      }
    }
  } catch (err) {
    console.error(`Error calculating size for ${dirPath}:`, err.message);
  }
  return size;
};
