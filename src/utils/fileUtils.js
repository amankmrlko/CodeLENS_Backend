// src/utils/fileUtils.js
import fs from "fs-extra";
import path from "path";

const IGNORED_FOLDERS = [
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "coverage",
  ".cache",
];
const IGNORED_FILES = [".DS_Store", "package-lock.json", "yarn.lock"];
const CODE_EXTENSIONS = [
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".py",
  ".java",
  ".cpp",
  ".go",
  ".rs",
  ".md",
  ".json",
  ".yaml",
  ".yml",
];
const MAX_FILE_SIZE = 100000; // 100KB per file

/**
 * Recursively read repository files with depth limit
 */
export const readRepoFiles = (repoPath, depth = 0, maxDepth = 2) => {
  if (!fs.existsSync(repoPath) || depth > maxDepth) return [];

  const entries = fs.readdirSync(repoPath, { withFileTypes: true });
  let files = [];

  for (const entry of entries) {
    const fullPath = path.join(repoPath, entry.name);
    const relativePath = fullPath.replace(repoPath + path.sep, "");

    // Skip ignored folders
    if (entry.isDirectory() && IGNORED_FOLDERS.includes(entry.name)) {
      continue;
    }

    // Skip ignored files
    if (entry.isFile() && IGNORED_FILES.includes(entry.name)) {
      continue;
    }

    if (entry.isDirectory()) {
      files = files.concat(readRepoFiles(fullPath, depth + 1, maxDepth));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();

      // Only include supported code files
      if (!CODE_EXTENSIONS.includes(ext)) continue;

      const stats = fs.statSync(fullPath);

      // Skip files that are too large
      if (stats.size > MAX_FILE_SIZE) {
        console.log(
          `⚠️  Skipping large file: ${relativePath} (${(
            stats.size / 1024
          ).toFixed(2)}KB)`
        );
        continue;
      }

      try {
        const content = fs.readFileSync(fullPath, "utf-8");
        files.push({
          path: relativePath,
          content,
          size: stats.size,
          extension: ext,
        });
      } catch (err) {
        console.error(`Error reading file ${relativePath}:`, err.message);
      }
    }
  }

  return files;
};

/**
 * Filter files relevant to the query using keyword matching
 */
export const filterRelevantFiles = (files, query, maxFiles = 10) => {
  const queryLower = query.toLowerCase();
  const keywords = queryLower.split(/\s+/).filter((w) => w.length > 2);

  // Score each file based on relevance
  const scoredFiles = files.map((file) => {
    let score = 0;
    const fileLower = file.path.toLowerCase();
    const contentLower = file.content.toLowerCase();

    // File path matches are highly relevant
    keywords.forEach((keyword) => {
      if (fileLower.includes(keyword)) score += 10;
      if (contentLower.includes(keyword)) score += 1;
    });

    // Prioritize certain file types
    if (file.path.includes("README")) score += 5;
    if (file.path.includes("index") || file.path.includes("main")) score += 3;
    if (file.extension === ".md") score += 2;

    return { ...file, score };
  });

  // Sort by score and return top N
  return scoredFiles.sort((a, b) => b.score - a.score).slice(0, maxFiles);
};

/**
 * Estimate token count (rough approximation)
 * ~1 token per 4 characters for English text
 */
export const estimateTokens = (text) => {
  return Math.ceil(text.length / 4);
};

/**
 * Truncate content to fit within token limit
 */
export const truncateToTokenLimit = (content, maxTokens) => {
  const estimatedTokens = estimateTokens(content);

  if (estimatedTokens <= maxTokens) return content;

  const ratio = maxTokens / estimatedTokens;
  const targetLength = Math.floor(content.length * ratio);

  return content.substring(0, targetLength) + "\n... (truncated)";
};

/**
 * Get file statistics for a repository
 */
export const getRepoStats = (files) => {
  const stats = {
    totalFiles: files.length,
    totalSize: 0,
    byExtension: {},
    largestFiles: [],
  };

  files.forEach((file) => {
    stats.totalSize += file.size;

    const ext = file.extension || "other";
    if (!stats.byExtension[ext]) {
      stats.byExtension[ext] = { count: 0, size: 0 };
    }
    stats.byExtension[ext].count++;
    stats.byExtension[ext].size += file.size;
  });

  stats.largestFiles = files
    .sort((a, b) => b.size - a.size)
    .slice(0, 5)
    .map((f) => ({ path: f.path, size: f.size }));

  return stats;
};
