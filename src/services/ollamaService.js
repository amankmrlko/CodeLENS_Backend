// src/services/ollamaService.js
import axios from "axios";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const DEFAULT_MODEL = process.env.OLLAMA_MODEL || "mistral:7b-instruct-q4_K_M";
const DEFAULT_TIMEOUT = parseInt(process.env.OLLAMA_TIMEOUT) || 300000; // 5 minutes default

/**
 * Query Ollama API with enhanced error handling
 */
export const queryOllama = async (prompt, options = {}) => {
  const {
    model = DEFAULT_MODEL,
    timeout = DEFAULT_TIMEOUT,
    maxTokens = 1000,
    temperature = 0.7,
    stream = false,
  } = options;

  try {
    const response = await axios.post(
      `${OLLAMA_URL}/api/generate`,
      {
        model,
        prompt,
        stream,
        options: {
          num_predict: maxTokens,
          temperature,
          top_k: 40,
          top_p: 0.9,
          stop: ["</answer>", "---END---"],
        },
      },
      {
        timeout,
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!response.data || !response.data.response) {
      throw new Error("Invalid response from Ollama");
    }

    return response.data.response.trim();
  } catch (error) {
    // Handle specific error cases
    if (error.code === "ECONNREFUSED") {
      throw new Error(
        "Cannot connect to Ollama service. Make sure Ollama is running."
      );
    }

    if (error.code === "ETIMEDOUT" || error.code === "ECONNABORTED") {
      throw new Error(
        "Ollama request timed out. Try a shorter query or increase timeout."
      );
    }

    if (error.response) {
      const status = error.response.status;
      if (status === 404) {
        throw new Error(
          `Model '${model}' not found. Run: ollama pull ${model}`
        );
      }
      if (status === 500) {
        throw new Error("Ollama internal error. Check Ollama logs.");
      }
    }

    throw new Error(`Ollama query failed: ${error.message}`);
  }
};

/**
 * Check if Ollama service is available
 */
export const checkOllamaHealth = async () => {
  try {
    const response = await axios.get(`${OLLAMA_URL}/api/tags`, {
      timeout: 5000,
    });
    return {
      available: true,
      models: response.data.models || [],
    };
  } catch (error) {
    return {
      available: false,
      error: error.message,
    };
  }
};

/**
 * List available Ollama models
 */
export const listModels = async () => {
  try {
    const response = await axios.get(`${OLLAMA_URL}/api/tags`, {
      timeout: 5000,
    });
    return response.data.models || [];
  } catch (error) {
    throw new Error(`Failed to list models: ${error.message}`);
  }
};

/**
 * Stream Ollama response (for future implementation)
 */
export const streamOllama = async (prompt, onChunk, options = {}) => {
  const {
    model = DEFAULT_MODEL,
    timeout = DEFAULT_TIMEOUT,
    maxTokens = 1000,
  } = options;

  try {
    const response = await axios.post(
      `${OLLAMA_URL}/api/generate`,
      {
        model,
        prompt,
        stream: true,
        options: { num_predict: maxTokens },
      },
      {
        timeout,
        responseType: "stream",
      }
    );

    return new Promise((resolve, reject) => {
      let fullResponse = "";

      response.data.on("data", (chunk) => {
        try {
          const lines = chunk
            .toString()
            .split("\n")
            .filter((l) => l.trim());
          for (const line of lines) {
            const parsed = JSON.parse(line);
            if (parsed.response) {
              fullResponse += parsed.response;
              onChunk(parsed.response);
            }
            if (parsed.done) {
              resolve(fullResponse);
            }
          }
        } catch (err) {
          console.error("Stream parsing error:", err);
        }
      });

      response.data.on("error", reject);
    });
  } catch (error) {
    throw new Error(`Streaming failed: ${error.message}`);
  }
};
