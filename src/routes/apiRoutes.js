// src/routes/apiRoutes.js
import express from "express";
import { handleQuery } from "../controllers/queryController.js";
import { handleRepoUpload } from "../controllers/repoController.js";
import {
  getCacheStats,
  clearCache,
  verifyGithubToken,
} from "../services/githubService.js";
import { checkOllamaHealth, listModels } from "../services/ollamaService.js";
import fs from "fs";
import path from "path";

const router = express.Router();

// Simple in-memory rate limiting
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 minute
const MAX_REQUESTS = 10; // per window

const rateLimit = (req, res, next) => {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();

  if (!rateLimitMap.has(ip)) {
    rateLimitMap.set(ip, []);
  }

  const requests = rateLimitMap.get(ip);
  const recentRequests = requests.filter(
    (time) => now - time < RATE_LIMIT_WINDOW
  );

  if (recentRequests.length >= MAX_REQUESTS) {
    return res.status(429).json({
      error: "Rate limit exceeded",
      message: `Maximum ${MAX_REQUESTS} requests per minute`,
      retryAfter: Math.ceil(
        (RATE_LIMIT_WINDOW - (now - recentRequests[0])) / 1000
      ),
    });
  }

  recentRequests.push(now);
  rateLimitMap.set(ip, recentRequests);

  next();
};

// Clean up rate limit map periodically
setInterval(() => {
  const now = Date.now();
  for (const [ip, requests] of rateLimitMap.entries()) {
    const recent = requests.filter((time) => now - time < RATE_LIMIT_WINDOW);
    if (recent.length === 0) {
      rateLimitMap.delete(ip);
    } else {
      rateLimitMap.set(ip, recent);
    }
  }
}, RATE_LIMIT_WINDOW);

// Health check
router.get("/", (req, res) => {
  res.json({
    status: "online",
    service: "CodeLens MCP Server",
    version: "1.0.0",
    endpoints: [
      "GET /api/",
      "GET /api/health",
      "POST /api/upload",
      "POST /api/query",
      "GET /api/cache/stats",
      "DELETE /api/cache",
      "GET /api/models",
      "GET /api/github/verify",
    ],
  });
});

// Detailed health check
router.get("/health", async (req, res) => {
  try {
    const ollamaHealth = await checkOllamaHealth();
    const githubToken = await verifyGithubToken();

    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      services: {
        api: "online",
        ollama: ollamaHealth.available ? "online" : "offline",
        github: githubToken.valid ? "authenticated" : "no token",
        details: {
          ollama: ollamaHealth,
          github: githubToken,
        },
      },
    });
  } catch (error) {
    res.status(503).json({
      status: "unhealthy",
      error: error.message,
    });
  }
});

// Repository upload (with rate limiting)
router.post("/upload", rateLimit, handleRepoUpload);

// Query endpoint (with rate limiting)
router.post("/query", rateLimit, handleQuery);

// Get cache statistics
router.get("/cache/stats", (req, res) => {
  try {
    const stats = getCacheStats();
    res.json({
      cache: stats,
      cacheLocation: process.env.CACHE_DIR || "repo-cache",
    });
  } catch (error) {
    res.status(500).json({
      error: "Failed to get cache stats",
      details: error.message,
    });
  }
});

// Clear cache
router.delete("/cache", (req, res) => {
  try {
    const cacheDir = process.env.CACHE_DIR || path.resolve("repo-cache");

    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
      fs.mkdirSync(cacheDir, { recursive: true }); // recreate empty folder
    }

    res.json({
      message: "✅ All cached repositories deleted successfully",
      cacheLocation: cacheDir,
    });
  } catch (error) {
    console.error("Cache clear error:", error);
    res.status(500).json({
      error: "Failed to clear full cache",
      details: error.message,
    });
  }
});

// List available models
router.get("/models", async (req, res) => {
  try {
    const models = await listModels();
    res.json({
      models,
      default: process.env.OLLAMA_MODEL || "mistral:7b-instruct-q4_K_M",
    });
  } catch (error) {
    res.status(500).json({
      error: "Failed to list models",
      details: error.message,
    });
  }
});

// Verify GitHub token
router.get("/github/verify", async (req, res) => {
  try {
    const result = await verifyGithubToken();
    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: "Failed to verify token",
      details: error.message,
    });
  }
});

// Error handling middleware
router.use((err, req, res, next) => {
  console.error("API Error:", err);
  res.status(500).json({
    error: "Internal server error",
    message: process.env.NODE_ENV === "development" ? err.message : undefined,
  });
});

router.get("/debug/env", (req, res) => {
  res.json({
    hasToken: !!process.env.GITHUB_TOKEN,
    tokenPrefix: process.env.GITHUB_TOKEN?.substring(0, 10),
    allEnvKeys: Object.keys(process.env).filter(
      (k) => k.includes("GITHUB") || k.includes("PORT") || k.includes("OLLAMA")
    ),
  });
});

export default router;
