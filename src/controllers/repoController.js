// src/controllers/repoController.js
import { cloneOrUpdateRepo } from "../services/githubService.js";
import { readRepoFiles } from "../utils/fileUtils.js";

export const handleRepoUpload = async (req, res) => {
  const { repoUrl } = req.body;

  if (!repoUrl) return res.status(400).json({ error: "repoUrl is required" });

  try {
    const repoPath = await cloneOrUpdateRepo(repoUrl);
    const files = readRepoFiles(repoPath);

    res.json({
      message: "Repo processed successfully",
      fileCount: files.length,
    });
  } catch (error) {
    console.error("Repo error:", error.message);
    res.status(500).json({ error: "Failed to process repository" });
  }
};
