// src/controllers/queryController.js
import { queryOllama } from "../services/ollamaService.js";
import {
  getRepoPath,
  cloneOrUpdateRepo,
  validateRepoUrl,
} from "../services/githubService.js";
import {
  readRepoFiles,
  filterRelevantFiles,
  estimateTokens,
} from "../utils/fileUtils.js";

const MAX_CONTEXT_TOKENS = 4000; // Leave room for response
const MAX_FILES = 10;

export const handleQuery = async (req, res) => {
  const { repoUrl, query } = req.body;

  // Validation
  if (!repoUrl || !query) {
    return res.status(400).json({
      error: "Both repoUrl and query are required",
      details: {
        repoUrl: !repoUrl ? "Missing repository URL" : null,
        query: !query ? "Missing query text" : null,
      },
    });
  }

  if (query.length > 500) {
    return res.status(400).json({
      error: "Query too long (max 500 characters)",
    });
  }

  // Validate GitHub URL format
  if (!validateRepoUrl(repoUrl)) {
    return res.status(400).json({
      error: "Invalid GitHub repository URL",
      example: "https://github.com/username/repo",
    });
  }

  try {
    console.log(`📥 Processing query for: ${repoUrl}`);

    // Step 1: Clone or update repository
    const repoPath = await cloneOrUpdateRepo(repoUrl);
    console.log(`✓ Repository ready at: ${repoPath}`);

    // Step 2: Read repository files with depth limit
    const allFiles = readRepoFiles(repoPath, 0, 2);

    if (!allFiles.length) {
      return res.status(404).json({
        error: "No readable files found in repository",
        hint: "Repository may be empty or contain only binary files",
      });
    }

    console.log(`📂 Found ${allFiles.length} files`);

    // Step 3: Filter files relevant to the query
    const relevantFiles = filterRelevantFiles(allFiles, query, MAX_FILES);
    console.log(`🎯 Selected ${relevantFiles.length} relevant files`);

    // Step 4: Build context with token management
    let combinedContext = "";
    let tokenCount = 0;
    let includedFiles = 0;

    for (const file of relevantFiles) {
      const fileContext = `\n--- File: ${file.path} ---\n${file.content}\n`;
      const fileTokens = estimateTokens(fileContext);

      if (tokenCount + fileTokens > MAX_CONTEXT_TOKENS) {
        console.log(
          `⚠️  Token limit reached, stopping at ${includedFiles} files`
        );
        break;
      }

      combinedContext += fileContext;
      tokenCount += fileTokens;
      includedFiles++;
    }

    // Step 5: Construct optimized prompt
    const repoName = repoUrl.split("/").slice(-2).join("/").replace(".git", "");
    const finalPrompt = `You are a code analysis assistant for the GitHub repository: ${repoName}

Repository Context (${includedFiles} files):
${combinedContext}

User Question: ${query}

Instructions:
- Provide a clear, concise answer
- Reference specific files and line numbers when relevant
- If the context doesn't contain enough information, say so
- Format code snippets with proper syntax
- Be direct and avoid unnecessary explanations

Answer:`;

    console.log(`🤖 Querying Ollama (${tokenCount} tokens)...`);

    // Step 6: Query Ollama (no timeout limit)
    const answer = await queryOllama(finalPrompt, {
      maxTokens: 1000,
    });

    console.log(`✓ Response generated successfully`);

    // Step 7: Send response with metadata
    res.status(200).json({
      response: answer,
      metadata: {
        filesAnalyzed: includedFiles,
        totalFiles: allFiles.length,
        tokensUsed: tokenCount,
        repository: repoName,
      },
    });
  } catch (error) {
    console.error("❌ Query error:", error);

    // Specific error handling
    if (error.code === "ECONNREFUSED") {
      return res.status(503).json({
        error: "Cannot connect to Ollama service",
        details: "Make sure Ollama is running on http://localhost:11434",
        hint: "Run 'ollama serve' in your terminal",
      });
    }

    if (error.message.includes("Authentication")) {
      return res.status(401).json({
        error: "GitHub authentication failed",
        details: error.message,
      });
    }

    if (error.message.includes("not found")) {
      return res.status(404).json({
        error: "Repository not found",
        details: "Check if the repository URL is correct and accessible",
      });
    }

    // Generic error response
    res.status(500).json({
      error: "Failed to process query",
      details:
        process.env.NODE_ENV === "development"
          ? error.message
          : "Internal server error",
    });
  }
};
