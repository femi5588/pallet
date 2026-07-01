import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import * as xlsx from "xlsx";

// Setup Express app
const app = express();
const PORT = 3000;

// Increase payload limit to handle larger files (PDFs, images)
app.use(express.json({ limit: "50mb" }));

// Lazy init Gemini AI
let aiClient: GoogleGenAI | null = null;

function getGeminiClient() {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is required. Please set it in Settings > Secrets.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// Helper to execute Gemini generateContent with auto-retries and fallback
async function generateContentWithRetry(ai: any, params: any, maxRetries = 4, initialDelayMs = 1500) {
  let attempt = 0;
  while (true) {
    try {
      console.log(`Sending Gemini request (Attempt ${attempt + 1}/${maxRetries + 1}) using model: ${params.model}`);
      return await ai.models.generateContent(params);
    } catch (error: any) {
      attempt++;
      const errorMessage = error?.message || "";
      const statusCode = error?.status || error?.code || error?.statusCode || 500;
      
      console.error(`Gemini attempt ${attempt} failed with status ${statusCode}. Error: ${errorMessage}`);
      
      const isTransient = 
        statusCode === 503 || 
        statusCode === 429 || 
        statusCode === 500 || 
        errorMessage.includes("503") || 
        errorMessage.includes("temporary") || 
        errorMessage.includes("demand") ||
        errorMessage.includes("UNAVAILABLE") ||
        errorMessage.includes("RESOURCE_EXHAUSTED") ||
        errorMessage.includes("overloaded");

      if (attempt > maxRetries || !isTransient) {
        // If we exhausted retries on gemini-3.5-flash, let's try a fallback model
        if (params.model === "gemini-3.5-flash") {
          console.warn("Retries exhausted on gemini-3.5-flash. Falling back to gemini-3.1-flash-lite...");
          try {
            const fallbackParams = { ...params, model: "gemini-3.1-flash-lite" };
            return await ai.models.generateContent(fallbackParams);
          } catch (fallbackError: any) {
            console.error("Fallback to gemini-3.1-flash-lite also failed:", fallbackError);
            throw fallbackError;
          }
        }
        throw error;
      }
      
      const delay = initialDelayMs * Math.pow(2, attempt - 1) * (0.8 + Math.random() * 0.4); // Exponential backoff with jitter
      console.log(`Waiting ${Math.round(delay)}ms before retry...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

// API endpoint for file extraction
app.post("/api/extract", async (req, res) => {
  try {
    const { base64Data, fileName, fileType } = req.body;

    if (!base64Data) {
      return res.status(400).json({ error: "Missing file data (base64Data is required)" });
    }

    // Initialize Gemini API
    let ai;
    try {
      ai = getGeminiClient();
    } catch (err: any) {
      console.error(err);
      return res.status(500).json({
        error: err.message || "Gemini API key is missing or not configured.",
        isKeyMissing: true,
      });
    }

    console.log(`Processing file: ${fileName} (${fileType})`);

    let geminiResponse;

    // Standard prompt instructing Gemini how to find the fields and formatting required
    const extractionPrompt = `
      You are a specialized document extraction assistant. Analyze the purchase order (PO) provided and extract the following fields.
      
      Look for these exact fields:
      1. "poNumber": The Purchase Order (PO) Number. Look for "Purchase Order No.", "PO Number", "PO No.", "Purchase Order #", or similar identifiers.
      2. "departmentNumber": The Department Number. Look for "Dept No", "Department Number", "Department", "Dept", or similar.
      3. "totalUnits": The total unit quantity of all items being ordered. Look for "Total Quantity", "Total Units", "Total Pcs", or sum up the quantities.
      4. "supplierStyleNo": The Supplier Style Number or Style Code if available. Look for "Style No", "Style Number", "Supplier Ref", "Item Code", or similar. If there are multiple, combine them as a comma-separated string, or return the primary one. If not found, return null.
      5. "sizes": Look for a list or table of sizes (e.g., S, M, L, XL, XS, One Size, etc.) and their individual quantities. If found, list them. If no explicit sizes are listed in the PO, return an empty array.

      Be precise and exact. Only return values that are actually present or can be directly inferred from the PO document.
    `;

    if (fileType.includes("sheet") || fileType.includes("excel") || fileType.includes("spreadsheet") || fileName.endsWith(".xlsx") || fileName.endsWith(".xls")) {
      // Excel File Parsing:
      // Since Gemini handles text beautifully, we extract the spreadsheets' CSV contents first.
      console.log("Parsing Excel file using xlsx");
      const buffer = Buffer.from(base64Data, "base64");
      const workbook = xlsx.read(buffer, { type: "buffer" });
      
      let excelText = "";
      workbook.SheetNames.forEach((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const csv = xlsx.utils.sheet_to_csv(sheet);
        excelText += `### Sheet: ${sheetName} ###\n${csv}\n\n`;
      });

      console.log("Sending Excel CSV text to Gemini");
      geminiResponse = await generateContentWithRetry(ai, {
        model: "gemini-3.5-flash",
        contents: [
          extractionPrompt,
          `Here is the spreadsheet content extracted from the Purchase Order:\n\n${excelText}`
        ],
        config: {
          responseMimeType: "application/json",
          thinkingConfig: {
            thinkingLevel: "MINIMAL",
          },
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              poNumber: { type: Type.STRING, description: "TK Maxx Purchase Order Number" },
              departmentNumber: { type: Type.STRING, description: "Department Number" },
              totalUnits: { type: Type.INTEGER, description: "Total quantity of units" },
              supplierStyleNo: { type: Type.STRING, description: "Supplier Style Number(s) or null" },
              sizes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    size: { type: Type.STRING },
                    quantity: { type: Type.INTEGER }
                  },
                  required: ["size", "quantity"]
                }
              }
            },
            required: ["poNumber", "departmentNumber", "totalUnits"]
          }
        }
      });

    } else {
      // PDF or Image File:
      // Send directly to Gemini 3.5 Flash using inlineData
      let mimeType = fileType;
      // Normalise mimeType for PDF/Image
      if (fileName.endsWith(".pdf")) {
        mimeType = "application/pdf";
      } else if (fileName.endsWith(".png")) {
        mimeType = "image/png";
      } else if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) {
        mimeType = "image/jpeg";
      }

      console.log(`Sending file directly to Gemini as inlineData (${mimeType})`);
      geminiResponse = await generateContentWithRetry(ai, {
        model: "gemini-3.5-flash",
        contents: [
          {
            inlineData: {
              data: base64Data,
              mimeType: mimeType,
            },
          },
          extractionPrompt,
        ],
        config: {
          responseMimeType: "application/json",
          thinkingConfig: {
            thinkingLevel: "MINIMAL",
          },
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              poNumber: { type: Type.STRING, description: "TK Maxx Purchase Order Number" },
              departmentNumber: { type: Type.STRING, description: "Department Number" },
              totalUnits: { type: Type.INTEGER, description: "Total quantity of units" },
              supplierStyleNo: { type: Type.STRING, description: "Supplier Style Number(s) or null" },
              sizes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    size: { type: Type.STRING },
                    quantity: { type: Type.INTEGER }
                  },
                  required: ["size", "quantity"]
                }
              }
            },
            required: ["poNumber", "departmentNumber", "totalUnits"]
          }
        }
      });
    }

    const jsonText = geminiResponse.text?.trim() || "{}";
    console.log("Raw Gemini Response:", jsonText);
    const result = JSON.parse(jsonText);

    return res.json(result);

  } catch (error: any) {
    console.error("Extraction error:", error);
    return res.status(500).json({ error: error.message || "An error occurred during extraction" });
  }
});

// Configure Vite middleware and static asset serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    console.log("Starting server in development mode with Vite middleware");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log("Starting server in production mode serving static dist folder");
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
