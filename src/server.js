// MUST load dotenv BEFORE importing app.js
import dotenv from "dotenv";
dotenv.config();

// NOW import app (after env is loaded)
import app from "./app.js";

const PORT = process.env.PORT || 5000;

// Log startup info
console.log("\n🔧 Environment Configuration:");
console.log(`   PORT: ${PORT}`);
console.log(`   NODE_ENV: ${process.env.NODE_ENV || "development"}`);
console.log(
  `   OLLAMA_URL: ${process.env.OLLAMA_URL || "http://localhost:11434"}`
);
console.log(
  `   GITHUB_TOKEN: ${
    process.env.GITHUB_TOKEN ? "✓ Configured" : "✗ Not configured"
  }`
);

app.listen(PORT, () => {
  console.log(`\n🚀 MCP Server running on http://localhost:${PORT}`);
  console.log(`📝 API Documentation: http://localhost:${PORT}/api\n`);
});
