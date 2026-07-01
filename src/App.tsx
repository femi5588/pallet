/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect, DragEvent, ChangeEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import { jsPDF } from "jspdf";
import {
  Upload,
  FileSpreadsheet,
  FileText,
  Printer,
  Download,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Edit3,
  Layers,
  Settings,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  HelpCircle,
  Scissors
} from "lucide-react";
import { POData, POSize, LabelConfig } from "./types";

// Helper for default sizes list
const DEFAULT_SIZES_STR = "S, M, L, XL";

// ECLAT address (Keep fixed)
const SENDER_ADDRESS = {
  name: "ECLAT COSMETIC LTD (BAC)",
  addressLines: [
    "Unit 7",
    "Commonwealth Buildings",
    "Woolwich Church Street",
    "LONDON",
    "England",
    "SE18NS"
  ]
};

// TK Maxx Address (Keep fixed)
const RECEIVER_NAME = "TK Maxx Distribution Centre";

export default function App() {
  // Application State
  const [file, setFile] = useState<File | null>(null);
  const [base64File, setBase64File] = useState<string | null>(null);
  const [uploadState, setUploadState] = useState<"idle" | "uploading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isKeyMissing, setIsKeyMissing] = useState<boolean>(false);
  
  // Extracted PO Data
  const [poData, setPoData] = useState<POData>({
    poNumber: "50245861",
    departmentNumber: "28",
    totalUnits: 240,
    sizes: [
      { size: "S", quantity: 60 },
      { size: "M", quantity: 60 },
      { size: "L", quantity: 60 },
      { size: "XL", quantity: 60 }
    ]
  });

  // Sizes Text Input State (for quick edits)
  const [sizesInputStr, setSizesInputStr] = useState<string>("S, M, L, XL");

  // Carton Label Settings
  const [labelConfig, setLabelConfig] = useState<LabelConfig>({
    startingCarton: 1,
    totalCartons: 4,
    preTicketed: true,
    fragile: true,
    storeReady: true,
    leaveSizesEmpty: true,
    palletsCount: 1,
    layoutMode: "2-per-page"
  });

  // State to manage the active modal for asking the user for palletsCount upon PO upload
  const [showPalletPrompt, setShowPalletPrompt] = useState<boolean>(false);
  const [tempPalletsVal, setTempPalletsVal] = useState<number>(1);

  // Selected carton index in preview panel
  const [activePreviewLabel, setActivePreviewLabel] = useState<number>(1);

  // Staggered extraction steps for UI delight
  const [loadingStep, setLoadingStep] = useState<number>(0);
  const loadingMessages = [
    "Reading Purchase Order file...",
    "Gemini AI is analyzing document structure...",
    "OCR-ing scanned text and locating TK Maxx headers...",
    "Extracting PO Number, Department, and quantities...",
    "Finalizing size breakdown distribution..."
  ];

  // Drag-and-drop state
  const [isDragActive, setIsDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync size breakdown sum verification
  const sizesSum = poData.sizes.reduce((acc, s) => acc + s.quantity, 0);
  const isSumMatching = sizesSum === poData.totalUnits;

  // Auto-run loading steps during simulation
  useEffect(() => {
    let interval: any;
    if (uploadState === "uploading") {
      setLoadingStep(0);
      interval = setInterval(() => {
        setLoadingStep((prev) => {
          if (prev < loadingMessages.length - 1) {
            return prev + 1;
          }
          return prev;
        });
      }, 450);
    }
    return () => clearInterval(interval);
  }, [uploadState]);

  // Handle Quick Size text changes
  const handleSizesTextChange = (text: string) => {
    setSizesInputStr(text);
    const parsedSizes = text
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    
    if (parsedSizes.length > 0) {
      // Re-split total units among new sizes
      const splitList = distributeEqual(poData.totalUnits, parsedSizes);
      setPoData(prev => ({ ...prev, sizes: splitList }));
    }
  };

  // Distribution helper
  const distributeEqual = (total: number, sizeNames: string[]): POSize[] => {
    if (sizeNames.length === 0) return [];
    const baseQty = Math.floor(total / sizeNames.length);
    const remainder = total % sizeNames.length;
    return sizeNames.map((size, idx) => ({
      size,
      quantity: idx < remainder ? baseQty + 1 : baseQty
    }));
  };

  // Re-distribute sizes using current total units
  const handleEqualSplit = () => {
    const sizeNames = poData.sizes.map(s => s.size);
    if (sizeNames.length === 0) {
      handleSizesTextChange(DEFAULT_SIZES_STR);
    } else {
      const splitList = distributeEqual(poData.totalUnits, sizeNames);
      setPoData(prev => ({ ...prev, sizes: splitList }));
    }
  };

  // Update specific size quantity
  const handleSizeQtyChange = (idx: number, val: string) => {
    const num = parseInt(val, 10) || 0;
    const newSizes = [...poData.sizes];
    newSizes[idx].quantity = num;
    setPoData(prev => ({ ...prev, sizes: newSizes }));
  };

  // Add a size
  const handleAddSizeRow = () => {
    const newSizes = [...poData.sizes, { size: "NewSize", quantity: 0 }];
    setPoData(prev => ({ ...prev, sizes: newSizes }));
    setSizesInputStr(newSizes.map(s => s.size).join(", "));
  };

  // Delete a size
  const handleDeleteSizeRow = (idx: number) => {
    const newSizes = poData.sizes.filter((_, i) => i !== idx);
    setPoData(prev => ({ ...prev, sizes: newSizes }));
    setSizesInputStr(newSizes.map(s => s.size).join(", "));
  };

  // File Upload Drop Handlers
  const handleDrag = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setIsDragActive(true);
    } else if (e.type === "dragleave") {
      setIsDragActive(false);
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processSelectedFile(e.target.files[0]);
    }
  };

  // Read file as base64 and call server extraction
  const processSelectedFile = (selectedFile: File) => {
    setFile(selectedFile);
    setUploadState("uploading");
    setErrorMessage(null);
    setIsKeyMissing(false);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Str = (reader.result as string).split(",")[1];
        setBase64File(base64Str);

        const response = await fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            base64Data: base64Str,
            fileName: selectedFile.name,
            fileType: selectedFile.type || "application/octet-stream"
          })
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to process document");
        }

        if (data.isKeyMissing) {
          setIsKeyMissing(true);
          setUploadState("error");
          setErrorMessage(data.error);
          return;
        }

        // Apply extracted data
        setPoData({
          poNumber: data.poNumber || "50245861",
          departmentNumber: data.departmentNumber || "28",
          totalUnits: data.totalUnits || 100,
          sizes: data.sizes && data.sizes.length > 0 
            ? data.sizes 
            : distributeEqual(data.totalUnits || 100, ["S", "M", "L", "XL"])
        });

        // Sync sizes text input
        if (data.sizes && data.sizes.length > 0) {
          setSizesInputStr(data.sizes.map((s: any) => s.size).join(", "));
        } else {
          setSizesInputStr("S, M, L, XL");
        }

        // Open interactive pallet count prompt modal
        setTempPalletsVal(1);
        setShowPalletPrompt(true);
        setUploadState("success");
      } catch (err: any) {
        console.error(err);
        setUploadState("error");
        setErrorMessage(err.message || "An unexpected error occurred while parsing the Purchase Order.");
      }
    };

    reader.onerror = () => {
      setUploadState("error");
      setErrorMessage("Error reading local file file buffer.");
    };

    reader.readAsDataURL(selectedFile);
  };

  // Re-trigger extraction
  const handleRetryExtraction = () => {
    if (file) {
      processSelectedFile(file);
    } else {
      setUploadState("idle");
    }
  };

  // Vector-perfect jsPDF Label Generation
  const downloadPDF = () => {
    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4"
    });

    const mode = labelConfig.layoutMode || "2-per-page";
    const isCompact = mode === "3-per-page";
    const isSuperCompact = mode === "4-per-page";
    const totalLabels = labelConfig.totalCartons;
    const startNum = labelConfig.startingCarton;
    const labelsPerPage = isSuperCompact ? 4 : isCompact ? 3 : 2;
    const totalPages = Math.ceil(totalLabels / labelsPerPage);

    const labelW = 190;
    const labelH = isSuperCompact ? 62 : isCompact ? 85 : 130;
    const colWidth = 135 / 13; // 13 columns for sizes inside size table

    const drawLabel = (x: number, y: number, currentCartonNum: number) => {
      // 1. Draw outer border
      doc.setDrawColor(0);
      doc.setLineWidth(0.5);
      doc.rect(x, y, labelW, labelH);

      // 2. Horizontal separation lines
      const sep1 = isSuperCompact ? 20 : isCompact ? 30 : 45;
      const sep2 = isSuperCompact ? 34 : isCompact ? 50 : 75;
      const sep3 = isSuperCompact ? 44 : isCompact ? 62 : 95;

      doc.setLineWidth(0.4);
      doc.line(x, y + sep1, x + labelW, y + sep1); // Row 1 bottom
      doc.line(x, y + sep2, x + labelW, y + sep2); // Row 2 bottom
      doc.line(x, y + sep3, x + labelW, y + sep3); // Row 3 bottom

      // 3. Vertical dividing line for Row 1, 2, 3
      doc.line(x + 95, y, x + 95, y + sep3);

      // 4. Size table boundaries (Row 4)
      doc.line(x + 40, y + sep3, x + 40, y + labelH); // Size Breakdown text label column
      doc.line(x + 55, y + sep3, x + 55, y + labelH); // Size/Qty label column
      
      const gridMiddleY = sep3 + (labelH - sep3) / 2;
      doc.line(x + 40, y + gridMiddleY, x + labelW, y + gridMiddleY); // Grid horizontal dividing line

      // 5. Draw 13 size breakdown columns
      doc.setLineWidth(0.25);
      for (let i = 1; i <= 13; i++) {
        const colX = x + 55 + i * colWidth;
        doc.line(colX, y + sep3, colX, y + labelH);
      }

      // --- TEXT ELEMENTS ---

      // From Address Section (Top Left)
      doc.setFont("helvetica", "normal");
      if (isSuperCompact) {
        doc.setFontSize(6.5);
        doc.text("From:", x + 3, y + 3.5);
        doc.setFont("helvetica", "bold");
        doc.text(SENDER_ADDRESS.name, x + 11, y + 3.5);
        doc.setFont("helvetica", "normal");
        
        let addrY = y + 7;
        doc.text("Unit 7, Commonwealth Buildings, Woolwich Church St,", x + 11, addrY);
        doc.text("LONDON, England, SE18NS", x + 11, addrY + 2.8);
      } else if (isCompact) {
        doc.setFontSize(7.5);
        doc.text("From:", x + 3, y + 4.5);
        doc.setFont("helvetica", "bold");
        doc.text(SENDER_ADDRESS.name, x + 12, y + 4.5);
        doc.setFont("helvetica", "normal");
        
        // Compact address lines
        let addrY = y + 8.5;
        doc.text("Unit 7, Commonwealth Buildings, Woolwich Church St,", x + 12, addrY);
        doc.text("LONDON, England, SE18NS", x + 12, addrY + 3.5);
      } else {
        doc.setFontSize(8.5);
        doc.text("From:", x + 3, y + 6);
        doc.setFont("helvetica", "bold");
        doc.text(SENDER_ADDRESS.name, x + 14, y + 6);
        doc.setFont("helvetica", "normal");
        
        let addrY = y + 11;
        SENDER_ADDRESS.addressLines.forEach((line) => {
          doc.text(line, x + 14, addrY);
          addrY += 4.5;
        });
      }

      // TJX Europe Logo (Top Right)
      doc.setTextColor(220, 38, 38); // TJX Red
      doc.setFont("helvetica", "bolditalic");
      if (isSuperCompact) {
        doc.setFontSize(14);
        doc.text("TJX", x + 172, y + 6);
        doc.setFontSize(5);
        doc.text("EUROPE", x + 172, y + 8.5);
      } else if (isCompact) {
        doc.setFontSize(18);
        doc.text("TJX", x + 168, y + 7.5);
        doc.setFontSize(6.5);
        doc.text("EUROPE", x + 168, y + 10.5);
      } else {
        doc.setFontSize(26);
        doc.text("TJX", x + 168, y + 11);
        doc.setFontSize(8.5);
        doc.text("EUROPE", x + 168, y + 15);
      }
      doc.setTextColor(0, 0, 0); // Reset color

      // PO Info (Top Right Section)
      doc.setFont("helvetica", "normal");
      if (isSuperCompact) {
        doc.setFontSize(7.5);
        doc.text("TK Maxx PO Number:", x + 98, y + 6);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.text(poData.poNumber, x + 132, y + 6);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.text("Department Number:", x + 98, y + 12);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.text(poData.departmentNumber, x + 128, y + 12);
      } else if (isCompact) {
        doc.setFontSize(8.5);
        doc.text("TK Maxx PO Number:", x + 98, y + 8);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(poData.poNumber, x + 138, y + 8);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.text("Department Number:", x + 98, y + 16);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(poData.departmentNumber, x + 133, y + 16);
      } else {
        doc.setFontSize(10);
        doc.text("TK Maxx PO Number:", x + 98, y + 12);
        doc.setFont("helvetica", "bold");
        doc.text(poData.poNumber, x + 140, y + 12);

        doc.setFont("helvetica", "normal");
        doc.text("Department Number:", x + 98, y + 22);
        doc.setFont("helvetica", "bold");
        doc.text(poData.departmentNumber, x + 135, y + 22);
      }

      // To Address Section (Middle Left - Row 2)
      doc.setFont("helvetica", "normal");
      if (isSuperCompact) {
        doc.setFontSize(7.5);
        doc.text("To:", x + 3, y + 25);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.text(RECEIVER_NAME, x + 9, y + 25);
      } else if (isCompact) {
        doc.setFontSize(8);
        doc.text("To:", x + 3, y + 35);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(RECEIVER_NAME, x + 10, y + 35);
      } else {
        doc.setFontSize(9);
        doc.text("To:", x + 3, y + 51);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(RECEIVER_NAME, x + 14, y + 51);
      }

      // Carton Numbering (Middle Right) - Calculated as Pallet index of Total Pallets
      doc.setFont("helvetica", "normal");
      if (isSuperCompact) {
        doc.setFontSize(7.5);
        doc.text("Carton/Set....................... of .......................", x + 98, y + 25);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        const totalPalletsVal = labelConfig.palletsCount && labelConfig.palletsCount > 0 
          ? labelConfig.palletsCount 
          : Math.ceil(totalLabels / 4);
        const relativeLabelIdx = currentCartonNum - startNum + 1;
        const palletIdx = Math.ceil(relativeLabelIdx / 4);
        doc.text(palletIdx.toString(), x + 112, y + 24.5);
        doc.text(totalPalletsVal.toString(), x + 132, y + 24.5);

        // Pieces contained
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.text("No Pcs contained.......................", x + 98, y + 31);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.text(poData.totalUnits.toString(), x + 125, y + 30.5);
      } else if (isCompact) {
        doc.setFontSize(8);
        doc.text("Carton/Set....................... of .......................", x + 98, y + 36);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        const totalPalletsVal = labelConfig.palletsCount && labelConfig.palletsCount > 0 
          ? labelConfig.palletsCount 
          : Math.ceil(totalLabels / 4);
        const relativeLabelIdx = currentCartonNum - startNum + 1;
        const palletIdx = Math.ceil(relativeLabelIdx / 4);
        doc.text(palletIdx.toString(), x + 114, y + 35.5);
        doc.text(totalPalletsVal.toString(), x + 136, y + 35.5);

        // Pieces contained
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.text("No Pcs contained.......................", x + 98, y + 44);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(poData.totalUnits.toString(), x + 128, y + 43.5);
      } else {
        doc.setFontSize(9);
        doc.text("Carton/Set....................... of .......................", x + 98, y + 53);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        const totalPalletsVal = labelConfig.palletsCount && labelConfig.palletsCount > 0 
          ? labelConfig.palletsCount 
          : Math.ceil(totalLabels / 4);
        const relativeLabelIdx = currentCartonNum - startNum + 1;
        const palletIdx = Math.ceil(relativeLabelIdx / 4);
        doc.text(palletIdx.toString(), x + 116, y + 52.5);
        doc.text(totalPalletsVal.toString(), x + 142, y + 52.5);

        // Pieces contained
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.text("No Pcs contained.......................", x + 98, y + 64);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(poData.totalUnits.toString(), x + 132, y + 63.5);
      }

      // Packing List Indicator
      doc.setFont("helvetica", "normal");
      if (isSuperCompact) {
        doc.setFontSize(7.5);
        doc.text("Packing list enclosed in carton/set no:", x + 3, y + 39.5);
      } else if (isCompact) {
        doc.setFontSize(8);
        doc.text("Packing list enclosed in carton/set no:", x + 3, y + 57);
      } else {
        doc.setFontSize(9);
        doc.text("Packing list enclosed in carton/set no:", x + 3, y + 84);
      }

      // Tick Options Checkboxes (Row 3 Right) - Bold Active, No Circles
      if (isSuperCompact) {
        doc.setFontSize(7.5);

        // Pre-Ticketed:
        doc.setFont("helvetica", "normal");
        doc.text("Pre-Ticketed:", x + 98, y + 37.5);
        if (labelConfig.preTicketed) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 122, y + 37.5);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 128, y + 37.5);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 122, y + 37.5);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 128.5, y + 37.5);
        }

        // Fragile:
        doc.setFont("helvetica", "normal");
        doc.text("Fragile:", x + 98, y + 40.5);
        if (labelConfig.fragile) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 122, y + 40.5);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 128, y + 40.5);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 122, y + 40.5);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 128.5, y + 40.5);
        }

        // Store Ready:
        doc.setFont("helvetica", "normal");
        doc.text("Store Ready:", x + 98, y + 43.5);
        if (labelConfig.storeReady) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 122, y + 43.5);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 128, y + 43.5);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 122, y + 43.5);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 128.5, y + 43.5);
        }
      } else if (isCompact) {
        doc.setFontSize(8);

        // Pre-Ticketed:
        doc.setFont("helvetica", "normal");
        doc.text("Pre-Ticketed:", x + 98, y + 54);
        if (labelConfig.preTicketed) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 126, y + 54);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 132.5, y + 54);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 126, y + 54);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 133.5, y + 54);
        }

        // Fragile:
        doc.setFont("helvetica", "normal");
        doc.text("Fragile:", x + 98, y + 57.5);
        if (labelConfig.fragile) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 126, y + 57.5);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 132.5, y + 57.5);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 126, y + 57.5);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 133.5, y + 57.5);
        }

        // Store Ready:
        doc.setFont("helvetica", "normal");
        doc.text("Store Ready:", x + 98, y + 61);
        if (labelConfig.storeReady) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 126, y + 61);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 132.5, y + 61);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 126, y + 61);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 133.5, y + 61);
        }
      } else {
        doc.setFontSize(9);

        // Pre-Ticketed:
        doc.setFont("helvetica", "normal");
        doc.text("Pre-Ticketed:", x + 98, y + 81);
        if (labelConfig.preTicketed) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 132, y + 81);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 138.5, y + 81);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 132, y + 81);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 139.5, y + 81);
        }

        // Fragile:
        doc.setFont("helvetica", "normal");
        doc.text("Fragile:", x + 98, y + 86);
        if (labelConfig.fragile) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 132, y + 86);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 138.5, y + 86);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 132, y + 86);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 139.5, y + 86);
        }

        // Store Ready:
        doc.setFont("helvetica", "normal");
        doc.text("Store Ready:", x + 98, y + 91);
        if (labelConfig.storeReady) {
          doc.setFont("helvetica", "bold");
          doc.text("Yes", x + 132, y + 91);
          doc.setFont("helvetica", "normal");
          doc.text("/No", x + 138.5, y + 91);
        } else {
          doc.setFont("helvetica", "normal");
          doc.text("Yes/", x + 132, y + 91);
          doc.setFont("helvetica", "bold");
          doc.text("No", x + 139.5, y + 91);
        }
      }
      doc.setFont("helvetica", "normal");

      // Size breakdown label
      doc.setFont("helvetica", "bold");
      if (isSuperCompact) {
        doc.setFontSize(7.5);
        doc.text("Size breakdown", x + 3, y + 54);

        // Table Row Titles
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.text("Size", x + 47.5, y + 49.5, { align: "center" });
        doc.text("Quantity", x + 47.5, y + 58.5, { align: "center" });
      } else if (isCompact) {
        doc.setFontSize(8.5);
        doc.text("Size breakdown", x + 3, y + 75.5);

        // Table Row Titles
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.text("Size", x + 47.5, y + 69, { align: "center" });
        doc.text("Quantity", x + 47.5, y + 81, { align: "center" });
      } else {
        doc.setFontSize(10);
        doc.text("Size breakdown", x + 3, y + 113.5);

        // Table Row Titles
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.text("Size", x + 47.5, y + 104, { align: "center" });
        doc.text("Quantity", x + 47.5, y + 122.5, { align: "center" });
      }

      // Draw Size cells and Qty cells (up to 13)
      if (!labelConfig.leaveSizesEmpty) {
        for (let j = 0; j < 13; j++) {
          const cellX = x + 55 + j * colWidth + colWidth / 2;
          const sizeObj = poData.sizes[j];
          if (sizeObj) {
            doc.setFont("helvetica", "bold");
            if (isSuperCompact) {
              doc.setFontSize(7);
              doc.text(sizeObj.size, cellX, y + 49.5, { align: "center" });
              doc.setFont("helvetica", "normal");
              doc.text(sizeObj.quantity.toString(), cellX, y + 58.5, { align: "center" });
            } else if (isCompact) {
              doc.setFontSize(8);
              doc.text(sizeObj.size, cellX, y + 69, { align: "center" });
              doc.setFont("helvetica", "normal");
              doc.text(sizeObj.quantity.toString(), cellX, y + 81, { align: "center" });
            } else {
              doc.setFontSize(9);
              doc.text(sizeObj.size, cellX, y + 104, { align: "center" });
              doc.setFont("helvetica", "normal");
              doc.text(sizeObj.quantity.toString(), cellX, y + 122.5, { align: "center" });
            }
          }
        }
      }
    };

    // Construct multi-page PDF document
    if (isSuperCompact) {
      for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
        if (pageIdx > 0) doc.addPage();

        const l1 = startNum + pageIdx * 4;
        const l2 = startNum + pageIdx * 4 + 1;
        const l3 = startNum + pageIdx * 4 + 2;
        const l4 = startNum + pageIdx * 4 + 3;

        // Draw Label 1
        drawLabel(10, 8, l1);

        // Draw scissors & separator cut line 1
        if (l2 <= startNum + totalLabels - 1) {
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.line(10, 75, 200, 75);
          doc.setLineDashPattern([], 0);

          doc.setFont("helvetica", "italic");
          doc.setFontSize(7);
          doc.text("✂ Cut along the line", 15, 73);

          // Draw Label 2
          drawLabel(10, 80, l2);
        }

        // Draw scissors & separator cut line 2
        if (l3 <= startNum + totalLabels - 1) {
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.line(10, 147, 200, 147);
          doc.setLineDashPattern([], 0);

          doc.setFont("helvetica", "italic");
          doc.setFontSize(7);
          doc.text("✂ Cut along the line", 15, 145);

          // Draw Label 3
          drawLabel(10, 152, l3);
        }

        // Draw scissors & separator cut line 3
        if (l4 <= startNum + totalLabels - 1) {
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.line(10, 219, 200, 219);
          doc.setLineDashPattern([], 0);

          doc.setFont("helvetica", "italic");
          doc.setFontSize(7);
          doc.text("✂ Cut along the line", 15, 217);

          // Draw Label 4
          doc.setLineWidth(0.5);
          drawLabel(10, 224, l4);
        }
      }
    } else if (isCompact) {
      for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
        if (pageIdx > 0) doc.addPage();

        const l1 = startNum + pageIdx * 3;
        const l2 = startNum + pageIdx * 3 + 1;
        const l3 = startNum + pageIdx * 3 + 2;

        // Draw Label 1
        drawLabel(10, 10, l1);

        // Draw scissors & separator cut line 1
        if (l2 <= startNum + totalLabels - 1) {
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.line(10, 100, 200, 100);
          doc.setLineDashPattern([], 0);

          doc.setFont("helvetica", "italic");
          doc.setFontSize(7.5);
          doc.text("✂ Cut along the line", 15, 98);

          // Draw Label 2
          drawLabel(10, 105, l2);
        }

        // Draw scissors & separator cut line 2
        if (l3 <= startNum + totalLabels - 1) {
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.line(10, 195, 200, 195);
          doc.setLineDashPattern([], 0);

          doc.setFont("helvetica", "italic");
          doc.setFontSize(7.5);
          doc.text("✂ Cut along the line", 15, 193);

          // Draw Label 3
          drawLabel(10, 200, l3);
        }
      }
    } else {
      for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
        if (pageIdx > 0) doc.addPage();

        const topLabelCartonNum = startNum + pageIdx * 2;
        const bottomLabelCartonNum = startNum + pageIdx * 2 + 1;

        // Draw Top Label
        drawLabel(10, 10, topLabelCartonNum);

        // Draw scissors & separator cut line
        if (bottomLabelCartonNum <= startNum + totalLabels - 1) {
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([2, 2], 0);
          doc.line(10, 147, 200, 147);
          doc.setLineDashPattern([], 0);

          doc.setFont("helvetica", "italic");
          doc.setFontSize(8);
          doc.text("✂ Cut along the line", 15, 145);

          // Draw Bottom Label
          drawLabel(10, 157, bottomLabelCartonNum);
        }
      }
    }

    doc.save("TK_Maxx_Packing_Labels.pdf");
  };

  // Browser Native Printing Handler
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-rose-500/30" id="app-root">
      
      {/* PALLET CONFIGURATION POPUP MODAL */}
      {showPalletPrompt && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 backdrop-blur-xl p-4 animate-fade-in" id="pallet-prompt-backdrop">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl relative ring-1 ring-white/10 before:absolute before:inset-x-0 before:-top-px before:h-px before:bg-gradient-to-r before:from-transparent before:via-rose-500/60 before:to-transparent" id="pallet-prompt-modal">
            <div className="flex items-center gap-2 mb-3">
              <span className="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 text-[10px] font-bold uppercase tracking-wider border border-rose-500/20">
                Setup Required
              </span>
              <span className="text-xs text-slate-500 font-mono">TK Maxx Standard</span>
            </div>
            
            <h3 className="text-lg font-bold text-white mb-2 tracking-tight">
              Pallet Configuration
            </h3>
            <p className="text-slate-400 text-xs mb-5 leading-relaxed">
              Your Purchase Order file has been processed successfully. Please define the active pallet quantity for the visual shipment.
            </p>
            
            <div className="bg-slate-950/80 p-5 rounded-xl border border-slate-800/80 mb-5 shadow-inner">
              <label className="block text-[10.5px] text-slate-500 mb-2 font-bold uppercase tracking-wider">Number of Pallets</label>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="1"
                  value={tempPalletsVal}
                  onChange={(e) => setTempPalletsVal(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3.5 text-2xl font-black text-white text-center focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/30 transition shadow-inner"
                  id="modal-pallets-input"
                  autoFocus
                />
              </div>
              <div className="text-slate-400 text-xs mt-3 bg-rose-500/5 p-3 rounded-lg border border-rose-500/10 space-y-1">
                <p className="flex items-center gap-1.5 font-medium text-slate-300">
                  <Layers className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>Shipment Conversion Rule:</span>
                </p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Each pallet contains exactly <strong className="text-white">4 cartons</strong>. This setting automatically schedules <strong className="text-rose-400 font-bold">{tempPalletsVal * 4}</strong> carton labels.
                </p>
              </div>
            </div>
            
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setLabelConfig(prev => ({
                    ...prev,
                    palletsCount: tempPalletsVal,
                    totalCartons: tempPalletsVal * 4
                  }));
                  setShowPalletPrompt(false);
                }}
                className="w-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-semibold px-4 py-3 rounded-xl text-xs transition duration-200 cursor-pointer shadow-lg shadow-rose-900/20 active:scale-[0.98] text-center flex items-center justify-center gap-2"
                id="btn-apply-pallets"
              >
                <span>Generate {tempPalletsVal * 4} Labels</span>
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* HEADER SECTION */}
      <header className="border-b border-slate-800/80 bg-slate-950/75 backdrop-blur-md sticky top-0 z-50 px-6 py-4 flex items-center justify-between no-print shadow-lg shadow-black/10">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-rose-600 to-red-700 flex items-center justify-center font-black text-lg tracking-tighter text-white shadow-lg shadow-rose-900/35 border border-rose-500/20 italic">
            TJX
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              TK Maxx Europe Packing Label Generator
              <span className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">v2.1 Stable</span>
            </h1>
            <p className="text-xs text-slate-400 font-medium">
              A4 layout utility powered by Gemini API • Automated Pallet Duplication
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-2.5">
          {uploadState === "success" && (
            <>
              <button
                onClick={handlePrint}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 hover:text-white text-sm font-semibold text-slate-300 transition-all duration-200 cursor-pointer shadow-sm active:scale-95"
                id="btn-print-native"
              >
                <Printer className="w-4 h-4 text-slate-400 group-hover:text-white" />
                <span>Print Labels</span>
              </button>
              <button
                onClick={downloadPDF}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-sm font-semibold text-white transition-all duration-200 shadow-md shadow-rose-950/20 cursor-pointer active:scale-95"
                id="btn-download-pdf"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* CORE WORKFLOW AREA */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 no-print">
        
        {/* LEFT CONTROL PANEL (6 COLS) */}
        <section className="lg:col-span-6 flex flex-col gap-6" id="panel-controls">
          
          {/* STEP 1: PO DOCUMENT UPLOAD */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-sm shadow-xl relative overflow-hidden">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-red-600 text-white flex items-center justify-center text-xs font-black shadow-md shadow-rose-950/40 border border-rose-400/20">1</span>
              Upload Purchase Order Document
            </h2>

            {uploadState === "idle" && (
              <div
                onDragEnter={handleDrag}
                onDragOver={handleDrag}
                onDragLeave={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`group border-2 border-dashed rounded-2xl p-8 text-center transition-all duration-300 cursor-pointer flex flex-col items-center justify-center gap-4 ${
                  isDragActive 
                    ? "border-rose-500 bg-rose-950/15 text-slate-100 shadow-lg shadow-rose-950/20" 
                    : "border-slate-800 hover:border-slate-700 bg-slate-950/40 text-slate-400 hover:text-slate-300"
                }`}
                id="dropzone-po"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".pdf,.png,.jpg,.jpeg,.xls,.xlsx"
                  className="hidden"
                />
                <div className="p-4 rounded-2xl bg-slate-900 ring-1 ring-slate-800 text-slate-300 group-hover:text-rose-400 group-hover:scale-105 transition-all duration-300 shadow-inner">
                  <Upload className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <p className="font-bold text-sm text-slate-200">
                    Drag &amp; drop PO file here, or <span className="text-rose-500 hover:text-rose-400 underline decoration-rose-500/30 decoration-2 underline-offset-4">browse files</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Supports PDFs, Excel spreadsheets, and image documents (PNG, JPEG)
                  </p>
                </div>
              </div>
            )}

            {uploadState === "uploading" && (
              <div className="border border-slate-850 bg-slate-950/50 rounded-2xl p-8 text-center flex flex-col items-center justify-center gap-4" id="loader-extraction">
                <div className="relative">
                  <div className="w-12 h-12 rounded-full border-2 border-slate-800 border-t-rose-500 animate-spin" />
                  <RefreshCw className="w-5 h-5 text-rose-500 absolute inset-0 m-auto animate-pulse" />
                </div>
                <div className="space-y-1.5">
                  <p className="font-bold text-sm text-slate-200">Processing Purchase Order...</p>
                  <AnimatePresence mode="wait">
                    <motion.p
                      key={loadingStep}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -5 }}
                      transition={{ duration: 0.2 }}
                      className="text-xs text-rose-400 font-mono font-medium"
                    >
                      {loadingMessages[loadingStep]}
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>
            )}

            {uploadState === "success" && file && (
              <div className="border border-slate-800 bg-slate-950/50 rounded-xl p-4 flex items-center justify-between shadow-inner" id="upload-success-indicator">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-950/60 text-emerald-400 border border-emerald-900/30">
                    {file.name.endsWith(".xlsx") || file.name.endsWith(".xls") ? (
                      <FileSpreadsheet className="w-5 h-5" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </div>
                  <div className="max-w-[280px]">
                    <p className="font-bold text-sm text-slate-200 truncate">{file.name}</p>
                    <p className="text-[11px] text-slate-500 font-medium">File processed and metrics parsed successfully</p>
                  </div>
                </div>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs bg-slate-800 hover:bg-slate-700 hover:text-white px-3.5 py-2 rounded-xl font-bold text-slate-300 transition-all duration-200 cursor-pointer active:scale-95 border border-slate-700/50"
                >
                  Replace File
                </button>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".pdf,.png,.jpg,.jpeg,.xls,.xlsx"
                  className="hidden"
                />
              </div>
            )}

            {uploadState === "error" && (
              <div className="border border-red-900 bg-red-950/10 rounded-xl p-5" id="extraction-error-card">
                <div className="flex gap-3">
                  <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <p className="font-semibold text-sm text-red-300">Extraction Unsuccessful</p>
                    <p className="text-xs text-slate-400 leading-relaxed">{errorMessage}</p>
                    
                    {isKeyMissing && (
                      <div className="p-3 bg-slate-900 rounded-lg border border-slate-800 text-xs text-slate-400 space-y-2">
                        <p className="font-medium text-slate-300">Configure your Gemini API Key:</p>
                        <ol className="list-decimal pl-4 space-y-1">
                          <li>Click the <strong>Settings</strong> button in the AI Studio sidebar or top right.</li>
                          <li>Open the <strong>Secrets</strong> drawer.</li>
                          <li>Add a secret with the name <code className="bg-slate-800 text-slate-200 px-1 py-0.5 rounded font-mono">GEMINI_API_KEY</code>.</li>
                        </ol>
                      </div>
                    )}

                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={handleRetryExtraction}
                        className="text-xs bg-red-900/40 hover:bg-red-900/60 text-red-200 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer"
                      >
                        Try Again
                      </button>
                      <button
                        onClick={() => {
                          setUploadState("idle");
                          setFile(null);
                        }}
                        className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer"
                      >
                        Upload Another File
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* STEP 2: REVIEW EXTRACTED DETAILS */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-sm shadow-xl">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-red-600 text-white flex items-center justify-center text-xs font-black shadow-md shadow-rose-950/40 border border-rose-400/20">2</span>
              Review &amp; Edit extracted fields
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-2 uppercase tracking-wider">TK Maxx PO Number</label>
                <input
                  type="text"
                  value={poData.poNumber}
                  onChange={(e) => setPoData(prev => ({ ...prev, poNumber: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/25 transition duration-200 hover:bg-slate-950/80 shadow-inner font-mono"
                  id="input-po-number"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-2 uppercase tracking-wider">Department Number</label>
                <input
                  type="text"
                  value={poData.departmentNumber}
                  onChange={(e) => setPoData(prev => ({ ...prev, departmentNumber: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/25 transition duration-200 hover:bg-slate-950/80 shadow-inner font-mono"
                  id="input-dept-number"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-2 uppercase tracking-wider">Total Units</label>
                <input
                  type="number"
                  value={poData.totalUnits}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10) || 0;
                    setPoData(prev => ({ ...prev, totalUnits: val }));
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/25 transition duration-200 hover:bg-slate-950/80 shadow-inner font-bold"
                  id="input-total-units"
                />
              </div>
            </div>


          </div>

          {/* STEP 3: DYNAMIC LABELS AND CARD CONFIGURATION */}
          <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-6 backdrop-blur-sm shadow-xl">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-red-600 text-white flex items-center justify-center text-xs font-black shadow-md shadow-rose-950/40 border border-rose-400/20">3</span>
              Duplication &amp; Print Settings
            </h2>

            {/* Sheet Print Layout Mode Selection */}
            <div className="mb-5 bg-slate-950/40 p-1 rounded-xl border border-slate-850/80 grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => setLabelConfig(prev => ({ ...prev, layoutMode: "2-per-page" }))}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                  (labelConfig.layoutMode || "2-per-page") === "2-per-page"
                    ? "bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-md shadow-rose-950/20"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/40"
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <div className="text-left">
                  <span className="block leading-none">2 Labels</span>
                  <span className="text-[9px] opacity-75 font-normal block mt-0.5">A4 Portrait</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setLabelConfig(prev => ({ ...prev, layoutMode: "3-per-page" }))}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                  labelConfig.layoutMode === "3-per-page"
                    ? "bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-md shadow-rose-950/20"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/40"
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <div className="text-left">
                  <span className="block leading-none">3 Labels</span>
                  <span className="text-[9px] opacity-75 font-normal block mt-0.5">Compact</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setLabelConfig(prev => ({ ...prev, layoutMode: "4-per-page" }))}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                  labelConfig.layoutMode === "4-per-page"
                    ? "bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-md shadow-rose-950/20"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/40"
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <div className="text-left">
                  <span className="block leading-none">4 Labels</span>
                  <span className="text-[9px] opacity-75 font-normal block mt-0.5">Ultra-Compact</span>
                </div>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-2 uppercase tracking-wider">Number of Pallets</label>
                <input
                  type="number"
                  min="0"
                  value={labelConfig.palletsCount !== undefined ? labelConfig.palletsCount : 1}
                  onChange={(e) => {
                    const pallets = Math.max(0, parseInt(e.target.value, 10) || 0);
                    setLabelConfig(prev => ({
                      ...prev,
                      palletsCount: pallets,
                      totalCartons: pallets > 0 ? pallets * 4 : prev.totalCartons
                    }));
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/25 transition duration-200 hover:bg-slate-950/80 shadow-inner font-bold"
                  id="input-pallets-count"
                  placeholder="e.g. 1"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-2 uppercase tracking-wider">Starting Carton</label>
                <input
                  type="number"
                  min="1"
                  value={labelConfig.startingCarton}
                  onChange={(e) => {
                    const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                    setLabelConfig(prev => ({ ...prev, startingCarton: val }));
                    setActivePreviewLabel(val);
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/25 transition duration-200 hover:bg-slate-950/80 shadow-inner font-mono"
                  id="input-starting-carton"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-2 uppercase tracking-wider">Total Labels / Cartons</label>
                <input
                  type="number"
                  min="1"
                  value={labelConfig.totalCartons}
                  onChange={(e) => {
                    const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                    setLabelConfig(prev => ({
                      ...prev,
                      totalCartons: val,
                      palletsCount: Math.ceil(val / 4)
                    }));
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/25 transition duration-200 hover:bg-slate-950/80 shadow-inner font-bold"
                  id="input-total-cartons"
                />
              </div>
            </div>

            {/* Tick boxes option */}
            <div className="mt-5 pt-4 border-t border-slate-800/60 grid grid-cols-3 gap-3">
              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer hover:text-white transition select-none">
                <input
                  type="checkbox"
                  checked={labelConfig.preTicketed}
                  onChange={(e) => setLabelConfig(prev => ({ ...prev, preTicketed: e.target.checked }))}
                  className="rounded text-rose-500 focus:ring-rose-500/30 h-4.5 w-4.5 bg-slate-950 border-slate-850"
                />
                <span className="font-semibold">Pre-Ticketed</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer hover:text-white transition select-none">
                <input
                  type="checkbox"
                  checked={labelConfig.fragile}
                  onChange={(e) => setLabelConfig(prev => ({ ...prev, fragile: e.target.checked }))}
                  className="rounded text-rose-500 focus:ring-rose-500/30 h-4.5 w-4.5 bg-slate-950 border-slate-850"
                />
                <span className="font-semibold">Fragile: Yes</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer hover:text-white transition select-none">
                <input
                  type="checkbox"
                  checked={labelConfig.storeReady}
                  onChange={(e) => setLabelConfig(prev => ({ ...prev, storeReady: e.target.checked }))}
                  className="rounded text-rose-500 focus:ring-rose-500/30 h-4.5 w-4.5 bg-slate-950 border-slate-850"
                />
                <span className="font-semibold">Store Ready</span>
              </label>
            </div>

            {/* Special Explicit Request Option */}
            <div className="mt-4 pt-4 border-t border-slate-800/60">
              <label className="flex items-center gap-3 text-xs text-rose-200 cursor-pointer bg-rose-500/5 border border-rose-500/10 p-3 rounded-xl hover:bg-rose-500/10 transition">
                <input
                  type="checkbox"
                  checked={labelConfig.leaveSizesEmpty}
                  onChange={(e) => setLabelConfig(prev => ({ ...prev, leaveSizesEmpty: e.target.checked }))}
                  className="rounded text-rose-500 focus:ring-rose-500/30 h-4.5 w-4.5 bg-slate-950 border-slate-850 shrink-0"
                />
                <div className="space-y-0.5">
                  <span className="font-bold block text-slate-200 text-xs">Leave size breakdown boxes empty</span>
                  <span className="text-[10.5px] text-slate-500 block leading-normal">When checked, size and quantity cells in the grid will remain blank on printed labels for manual filling.</span>
                </div>
              </label>
            </div>

            <div className="mt-4 p-4 bg-slate-950/60 border border-slate-850 rounded-xl text-xs text-slate-400 space-y-1 shadow-inner">
              <p className="font-bold text-slate-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-rose-500" />
                <span>Duplication Schedule:</span>
              </p>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Will generate <strong className="text-white font-bold">{labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)}</strong> pallets of labels (<strong className="text-rose-400 font-bold">{labelConfig.totalCartons}</strong> total labels) spanning from{" "}
                <strong className="text-white font-mono font-medium">Pallet 1 of {labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)}</strong> to{" "}
                <strong className="text-white font-mono font-medium">Pallet {labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)} of {labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)}</strong> (4 identical labels per pallet).
              </p>
              <p className="text-[11px] text-rose-300 font-semibold pt-1">
                • Page Layout: <strong>{labelConfig.layoutMode === "4-per-page" ? "4 Labels per A4 page" : labelConfig.layoutMode === "3-per-page" ? "3 Labels per A4 page" : "2 Labels per A4 page"}</strong>, requiring <strong>{Math.ceil(labelConfig.totalCartons / (labelConfig.layoutMode === "4-per-page" ? 4 : labelConfig.layoutMode === "3-per-page" ? 3 : 2))}</strong> A4 sheets.
              </p>
            </div>
          </div>

        </section>

        {/* RIGHT VISUAL PREVIEW SIDEBAR (6 COLS) */}
        <section className="lg:col-span-6 flex flex-col gap-4" id="panel-preview">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-widest text-slate-400 uppercase flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              Live Print Layout Preview
            </h2>
            
            {/* Nav between generated cartons */}
            <div className="flex items-center gap-3 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800 text-xs shadow-md">
              <button
                disabled={activePreviewLabel <= labelConfig.startingCarton}
                onClick={() => setActivePreviewLabel(prev => Math.max(labelConfig.startingCarton, prev - 1))}
                className="p-1.5 hover:bg-slate-800 rounded-lg disabled:opacity-30 disabled:hover:bg-transparent transition text-slate-300 hover:text-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono text-slate-300 font-semibold select-none">
                Label <span className="text-rose-400 font-bold">{activePreviewLabel}</span> of {labelConfig.startingCarton + labelConfig.totalCartons - 1} <span className="text-slate-500">({Math.ceil((activePreviewLabel - labelConfig.startingCarton + 1) / 4)} of {labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)})</span>
              </span>
              <button
                disabled={activePreviewLabel >= labelConfig.startingCarton + labelConfig.totalCartons - 1}
                onClick={() => setActivePreviewLabel(prev => Math.min(labelConfig.startingCarton + labelConfig.totalCartons - 1, prev + 1))}
                className="p-1.5 hover:bg-slate-800 rounded-lg disabled:opacity-30 disabled:hover:bg-transparent transition text-slate-300 hover:text-white cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* HIGH-FIDELITY RE-CREATION OF THE PACKING LABEL AS IT WILL APPEAR ON THE PDF / A4 SHEET */}
          <div className="bg-slate-900/40 bg-dot-grid border border-slate-850 rounded-2xl p-6 md:p-10 flex flex-col items-center justify-center shadow-xl relative min-h-[640px] group transition-all duration-300 hover:border-slate-800">
            {/* Blueprint guidelines */}
            <div className="absolute top-3 left-4 text-[9px] font-mono text-slate-500 font-medium select-none pointer-events-none">
              A4 PORTRAIT SHEET • 1:1 SCALE RATIO
            </div>
            <div className="absolute top-3 right-4 text-[9px] font-mono text-slate-500 font-medium select-none pointer-events-none">
              GRID: 16PX • EPSON / CANON SAFE
            </div>

            {/* Simulated virtual page container */}
            <div className="w-full max-w-[420px] aspect-[1/1.414] bg-white text-black p-4 border border-slate-200 shadow-[0_30px_60px_-15px_rgba(0,0,0,0.85)] ring-1 ring-slate-800/20 rounded-lg relative overflow-hidden flex flex-col justify-between select-none transform transition-transform duration-300 hover:scale-[1.01]">
              
              {(() => {
                const renderPreviewLabel = (currentNum: number, layoutMode: "2-per-page" | "3-per-page" | "4-per-page", opacityClass = "") => {
                  const isCompact = layoutMode === "3-per-page";
                  const isSuperCompact = layoutMode === "4-per-page";
                  
                  let textClass = "text-[7.5px]";
                  if (isCompact) textClass = "text-[5.5px]";
                  if (isSuperCompact) textClass = "text-[4.5px]";

                  let headerMinH = "min-h-[45px]";
                  if (isCompact) headerMinH = "min-h-[30px]";
                  if (isSuperCompact) headerMinH = "min-h-[22px]";

                  let receiverMinH = "min-h-[36px]";
                  if (isCompact) receiverMinH = "min-h-[26px]";
                  if (isSuperCompact) receiverMinH = "min-h-[18px]";

                  let packingMinH = "min-h-[22px]";
                  if (isCompact) packingMinH = "min-h-[16px]";
                  if (isSuperCompact) packingMinH = "min-h-[12px]";

                  let sizeMinH = "min-h-[24px]";
                  if (isCompact) sizeMinH = "min-h-[18px]";
                  if (isSuperCompact) sizeMinH = "min-h-[14px]";

                  return (
                    <div className={`border-2 border-black p-1 md:p-2 flex-1 flex flex-col justify-between leading-tight font-sans relative ${opacityClass} ${textClass}`}>
                      {/* Header Row */}
                      <div className={`grid grid-cols-2 border-b-2 border-black divide-x-2 divide-black ${headerMinH}`}>
                        {/* From Address info */}
                        <div className="p-0.5 md:p-1 relative">
                          <span className="absolute top-0.5 left-0.5 font-normal text-[5.5px]">From:</span>
                          <div className="pl-4 font-bold text-[7px] leading-tight">ECLAT COSMETIC LTD (BAC)</div>
                          {!isCompact && !isSuperCompact && (
                            <div className="pl-4 text-[6.5px] text-gray-700 leading-normal">
                              Unit 7<br />
                              Commonwealth Buildings<br />
                              Woolwich Church Street<br />
                              LONDON<br />
                              England<br />
                              SE18NS
                            </div>
                          )}
                          {(isCompact || isSuperCompact) && (
                            <div className="pl-4 text-[5.5px] text-gray-700 leading-normal truncate">
                              Unit 7, London, SE18NS
                            </div>
                          )}
                        </div>

                        {/* PO details & LOGO */}
                        <div className="p-0.5 md:p-1 pl-1.5 md:pl-2 flex flex-col justify-center relative">
                          {/* TJX Europe Logo */}
                          <div className="absolute top-0.5 right-0.5 text-red-600 font-extrabold italic text-right leading-none">
                            <div className={`${isSuperCompact ? 'text-[8px]' : isCompact ? 'text-[10px]' : 'text-[14px]'} font-black tracking-tighter`}>TJX</div>
                            <div className={`${isSuperCompact ? 'text-[3px]' : isCompact ? 'text-[4px]' : 'text-[5px]'} tracking-wider font-bold`}>EUROPE</div>
                          </div>

                          <div className={`text-[6px] ${isSuperCompact ? 'space-y-0' : isCompact ? 'space-y-0.5 mt-0.5' : 'space-y-1.5 mt-1'}`}>
                            <div>TK Maxx PO: <strong className={`${isSuperCompact ? 'text-[6px]' : isCompact ? 'text-[7px]' : 'text-[8px]'}`}>{poData.poNumber}</strong></div>
                            <div>Dept No: <strong className={`${isSuperCompact ? 'text-[6px]' : isCompact ? 'text-[7px]' : 'text-[8px]'}`}>{poData.departmentNumber}</strong></div>
                          </div>
                        </div>
                      </div>

                      {/* Receiver & Carton Numbers Row */}
                      <div className={`grid grid-cols-2 border-b-2 border-black divide-x-2 divide-black ${receiverMinH}`}>
                        <div className="p-0.5 md:p-1 relative flex items-center">
                          <span className="absolute top-0.5 left-0.5 font-normal text-[5.5px]">To:</span>
                          <div className="pl-4 font-bold text-[7px] mt-0.5 truncate">{RECEIVER_NAME}</div>
                        </div>

                        <div className="p-0.5 md:p-1 pl-1.5 md:pl-2 flex flex-col justify-center gap-0.5">
                          <div className="text-[6px]">
                            Carton/Set: <strong className="text-[7px] font-bold">
                              {Math.ceil((currentNum - labelConfig.startingCarton + 1) / 4)}
                            </strong> of <strong className="text-[7px] font-bold">{labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)}</strong>
                          </div>
                          <div className="text-[6px]">
                            No Pcs contained: <strong className="text-[7px] font-bold">{poData.totalUnits}</strong>
                          </div>
                        </div>
                      </div>

                      {/* Packing list row */}
                      <div className={`grid grid-cols-2 border-b-2 border-black divide-x-2 divide-black items-center ${packingMinH}`}>
                        <div className="p-0.5 md:p-1 font-medium text-[6px]">
                          Packing list enclosed in carton/set no:
                        </div>
                        <div className="p-0.5 md:p-1 pl-1.5 md:pl-2 text-[5.5px] space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span>Pre-Ticketed:</span>
                            <span>
                              <span className={labelConfig.preTicketed ? "font-black text-black" : "font-normal text-gray-400"}>Yes</span>/
                              <span className={!labelConfig.preTicketed ? "font-black text-black" : "font-normal text-gray-400"}>No</span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Fragile:</span>
                            <span>
                              <span className={labelConfig.fragile ? "font-black text-black" : "font-normal text-gray-400"}>Yes</span>/
                              <span className={!labelConfig.fragile ? "font-black text-black" : "font-normal text-gray-400"}>No</span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Store Ready:</span>
                            <span>
                              <span className={labelConfig.storeReady ? "font-black text-black" : "font-normal text-gray-400"}>Yes</span>/
                              <span className={!labelConfig.storeReady ? "font-black text-black" : "font-normal text-gray-400"}>No</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Size Breakdown row */}
                      <div className={`grid grid-cols-12 divide-x divide-black items-stretch ${sizeMinH}`}>
                        <div className="col-span-3 p-0.5 md:p-1 font-bold text-[5.5px] md:text-[6px] flex items-center justify-center text-center bg-gray-50 uppercase leading-none">
                          Size breakdown
                        </div>
                        
                        <div className="col-span-9 grid grid-rows-2 divide-y divide-black">
                          {/* Size list */}
                          <div className="grid grid-cols-14 divide-x divide-black text-[5px] md:text-[5.5px] items-center text-center">
                            <div className="col-span-2 font-normal leading-none">Size</div>
                            {Array.from({ length: 12 }).map((_, colIdx) => {
                              const sObj = poData.sizes[colIdx];
                              return (
                                <div key={colIdx} className={`font-bold truncate px-0.5 leading-none ${sObj ? "" : "bg-gray-50/50"}`}>
                                  {sObj && !labelConfig.leaveSizesEmpty ? sObj.size : ""}
                                </div>
                              );
                            })}
                          </div>

                          {/* Quantity split */}
                          <div className="grid grid-cols-14 divide-x divide-black text-[5.5px] md:text-[6px] items-center text-center">
                            <div className="col-span-2 font-normal leading-none">Qty</div>
                            {Array.from({ length: 12 }).map((_, colIdx) => {
                              const sObj = poData.sizes[colIdx];
                              return (
                                <div key={colIdx} className={`px-0.5 font-medium leading-none ${sObj ? "" : "bg-gray-50/50"}`}>
                                  {sObj && !labelConfig.leaveSizesEmpty ? sObj.quantity : ""}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                };

                if (labelConfig.layoutMode === "4-per-page") {
                  return (
                    <>
                      {/* Label 1 */}
                      {renderPreviewLabel(activePreviewLabel, "4-per-page")}
                      
                      {/* Dotted cut line 1 */}
                      <div className="my-0.5 border-t border-dashed border-gray-400 relative py-0.5">
                        <div className="absolute top-1/2 left-4 transform -translate-y-1/2 text-gray-500 font-mono text-[5px] flex items-center gap-1">
                          <Scissors className="w-2 h-2 text-gray-400" />
                          <span>Cut</span>
                        </div>
                      </div>

                      {/* Label 2 */}
                      {renderPreviewLabel(
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 1 ? activePreviewLabel + 1 : activePreviewLabel,
                        "4-per-page",
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 1 ? "opacity-85" : "opacity-40"
                      )}

                      {/* Dotted cut line 2 */}
                      <div className="my-0.5 border-t border-dashed border-gray-400 relative py-0.5">
                        <div className="absolute top-1/2 left-4 transform -translate-y-1/2 text-gray-500 font-mono text-[5px] flex items-center gap-1">
                          <Scissors className="w-2 h-2 text-gray-400" />
                          <span>Cut</span>
                        </div>
                      </div>

                      {/* Label 3 */}
                      {renderPreviewLabel(
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 2 ? activePreviewLabel + 2 : activePreviewLabel,
                        "4-per-page",
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 2 ? "opacity-75" : "opacity-40"
                      )}

                      {/* Dotted cut line 3 */}
                      <div className="my-0.5 border-t border-dashed border-gray-400 relative py-0.5">
                        <div className="absolute top-1/2 left-4 transform -translate-y-1/2 text-gray-500 font-mono text-[5px] flex items-center gap-1">
                          <Scissors className="w-2 h-2 text-gray-400" />
                          <span>Cut</span>
                        </div>
                      </div>

                      {/* Label 4 */}
                      {renderPreviewLabel(
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 3 ? activePreviewLabel + 3 : activePreviewLabel,
                        "4-per-page",
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 3 ? "opacity-65" : "opacity-40"
                      )}
                    </>
                  );
                } else if (labelConfig.layoutMode === "3-per-page") {
                  return (
                    <>
                      {/* Label 1 */}
                      {renderPreviewLabel(activePreviewLabel, "3-per-page")}
                      
                      {/* Dotted cut line 1 */}
                      <div className="my-1 border-t border-dashed border-gray-400 relative py-0.5">
                        <div className="absolute top-1/2 left-4 transform -translate-y-1/2 text-gray-500 font-mono text-[6px] flex items-center gap-1">
                          <Scissors className="w-2.5 h-2.5 text-gray-400" />
                          <span>Cut along the line</span>
                        </div>
                      </div>

                      {/* Label 2 */}
                      {renderPreviewLabel(
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 1 ? activePreviewLabel + 1 : activePreviewLabel,
                        "3-per-page",
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 1 ? "opacity-85" : "opacity-40"
                      )}

                      {/* Dotted cut line 2 */}
                      <div className="my-1 border-t border-dashed border-gray-400 relative py-0.5">
                        <div className="absolute top-1/2 left-4 transform -translate-y-1/2 text-gray-500 font-mono text-[6px] flex items-center gap-1">
                          <Scissors className="w-2.5 h-2.5 text-gray-400" />
                          <span>Cut along the line</span>
                        </div>
                      </div>

                      {/* Label 3 */}
                      {renderPreviewLabel(
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 2 ? activePreviewLabel + 2 : activePreviewLabel,
                        "3-per-page",
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 2 ? "opacity-75" : "opacity-40"
                      )}
                    </>
                  );
                } else {
                  return (
                    <>
                      {/* Label 1 */}
                      {renderPreviewLabel(activePreviewLabel, "2-per-page")}

                      {/* Dotted Cut Line */}
                      <div className="my-2 border-t border-dashed border-gray-400 relative py-1">
                        <div className="absolute top-1/2 left-4 transform -translate-y-1/2 text-gray-500 font-mono text-[7px] flex items-center gap-1">
                          <Scissors className="w-3 h-3 text-gray-400" />
                          <span>Cut along the line</span>
                        </div>
                      </div>

                      {/* Label 2 */}
                      {renderPreviewLabel(
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 1 ? activePreviewLabel + 1 : activePreviewLabel,
                        "2-per-page",
                        activePreviewLabel < labelConfig.startingCarton + labelConfig.totalCartons - 1 ? "opacity-85" : "opacity-40"
                      )}
                    </>
                  );
                }
              })()}

            </div>
          </div>
        </section>

      </main>      {/* PRINT-ONLY AREA (This section is 100% hidden on browser screens and only displays during window.print()) */}
      <div className="hidden print-only" id="print-area">
        {(() => {
          const renderPrintLabelComponent = (currentNum: number, topOffset: string, layoutMode: "2-per-page" | "3-per-page" | "4-per-page") => {
            const isCompact = layoutMode === "3-per-page";
            const isSuperCompact = layoutMode === "4-per-page";
            const labelW = "190mm";
            const labelH = isSuperCompact ? "61.5mm" : isCompact ? "85mm" : "130mm";
            const colWidthNum = 135 / 13; // 10.3846 mm
            const sep1 = isSuperCompact ? "20mm" : isCompact ? "30mm" : "45mm";
            const sep2 = isSuperCompact ? "33mm" : isCompact ? "50mm" : "75mm";
            const sep3 = isSuperCompact ? "41.5mm" : isCompact ? "62mm" : "95mm";

            return (
              <div
                className="bg-white text-black border-[2.5px] border-black"
                style={{
                  position: "absolute",
                  top: topOffset,
                  left: "10mm",
                  width: labelW,
                  height: labelH,
                  boxSizing: "border-box"
                }}
              >
                {/* Vertical divider for Row 1, 2, 3 */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: "95mm",
                    width: "2px",
                    height: sep3,
                    backgroundColor: "black"
                  }}
                />

                {/* Horizontal separators */}
                <div style={{ position: "absolute", top: sep1, left: 0, width: "190mm", height: "2px", backgroundColor: "black" }} />
                <div style={{ position: "absolute", top: sep2, left: 0, width: "190mm", height: "2px", backgroundColor: "black" }} />
                <div style={{ position: "absolute", top: sep3, left: 0, width: "190mm", height: "2px", backgroundColor: "black" }} />

                {/* --- Row 1 Left: From Address --- */}
                <div
                  style={{
                    position: "absolute",
                    top: "1.5mm",
                    left: "2mm",
                    width: "91mm",
                    height: isSuperCompact ? "17mm" : isCompact ? "26mm" : "41mm",
                    fontSize: isSuperCompact ? "6.5px" : isCompact ? "8px" : "10px",
                    lineHeight: "1.3"
                  }}
                >
                  <span className="font-normal text-gray-500 mr-2" style={{ fontSize: isSuperCompact ? "6px" : isCompact ? "7.5px" : "9px" }}>From:</span>
                  <span className="font-bold" style={{ fontSize: isSuperCompact ? "7.5px" : isCompact ? "8.5px" : "10.5px" }}>{SENDER_ADDRESS.name}</span>
                  <div className="mt-1 space-y-0.5" style={{ paddingLeft: isSuperCompact ? "4mm" : isCompact ? "6mm" : "10mm" }}>
                    {isSuperCompact ? (
                      <div>Unit 7, Commonwealth Buildings, Woolwich, SE18NS</div>
                    ) : isCompact ? (
                      <>
                        <div>Unit 7, Commonwealth Buildings, Woolwich Church St</div>
                        <div>LONDON, England, SE18NS</div>
                      </>
                    ) : (
                      SENDER_ADDRESS.addressLines.map((line, idx) => (
                        <div key={idx}>{line}</div>
                      ))
                    )}
                  </div>
                </div>

                {/* --- Row 1 Right: PO Info & Logo --- */}
                <div style={{ position: "absolute", top: "1.5mm", left: "97mm", width: "91mm", height: isSuperCompact ? "17mm" : isCompact ? "26mm" : "41mm" }}>
                  {/* TJX Europe Logo */}
                  <div className="text-red-600 font-extrabold italic text-right leading-none" style={{ position: "absolute", top: isSuperCompact ? "0.5mm" : "2mm", right: "2mm" }}>
                    <div className="font-black tracking-tighter leading-none" style={{ fontSize: isSuperCompact ? "13px" : isCompact ? "18px" : "28px" }}>TJX</div>
                    <div className="tracking-wider font-bold" style={{ fontSize: isSuperCompact ? "5px" : isCompact ? "6.5px" : "9px" }}>EUROPE</div>
                  </div>

                  {/* PO metrics (big & bold) */}
                  <div
                    style={{
                      position: "absolute",
                      top: isSuperCompact ? "3.5mm" : isCompact ? "6mm" : "10mm",
                      left: "2mm",
                      width: "70mm"
                    }}
                    className={isSuperCompact ? "space-y-0.5" : isCompact ? "space-y-1" : "space-y-2.5"}
                  >
                    <div className="text-gray-800" style={{ fontSize: isSuperCompact ? "7.5px" : isCompact ? "9px" : "12px" }}>
                      TK Maxx PO Number:<br />
                      <strong className="font-black tracking-tight block text-black mt-0.5" style={{ fontSize: isSuperCompact ? "9px" : isCompact ? "11px" : "15.5px" }}>{poData.poNumber}</strong>
                    </div>
                    <div className="text-gray-800" style={{ fontSize: isSuperCompact ? "7.5px" : isCompact ? "9px" : "12px" }}>
                      Department Number:<br />
                      <strong className="font-black tracking-tight block text-black mt-0.5" style={{ fontSize: isSuperCompact ? "9px" : isCompact ? "11px" : "15.5px" }}>{poData.departmentNumber}</strong>
                    </div>
                  </div>
                </div>

                {/* --- Row 2 Left: To Address --- */}
                <div
                  style={{
                    position: "absolute",
                    top: sep1,
                    left: "2mm",
                    width: "91mm",
                    height: isSuperCompact ? "11.5mm" : isCompact ? "20mm" : "26mm"
                  }}
                  className="flex items-center"
                >
                  <span className="text-gray-500 font-normal" style={{ fontSize: isSuperCompact ? "6.5px" : isCompact ? "8px" : "9px", paddingLeft: "1mm" }}>To:</span>
                  <div style={{ paddingLeft: isSuperCompact ? "4mm" : isCompact ? "6mm" : "10mm" }}>
                    <div className="font-bold uppercase tracking-wide leading-snug" style={{ fontSize: isSuperCompact ? "9px" : isCompact ? "11px" : "14px" }}>{RECEIVER_NAME}</div>
                  </div>
                </div>

                {/* --- Row 2 Right: Carton & Pieces --- */}
                <div
                  style={{
                    position: "absolute",
                    top: sep1,
                    left: "97mm",
                    width: "91mm",
                    height: isSuperCompact ? "11.5mm" : isCompact ? "20mm" : "26mm",
                    boxSizing: "border-box",
                    paddingLeft: "2mm"
                  }}
                  className="flex flex-col justify-center gap-0.5"
                >
                  <div className="text-gray-800" style={{ fontSize: isSuperCompact ? "8px" : isCompact ? "10px" : "12.5px" }}>
                    Carton/Set: <strong className="font-black text-black ml-1" style={{ fontSize: isSuperCompact ? "10px" : isCompact ? "13px" : "17px" }}>
                      {Math.ceil((currentNum - labelConfig.startingCarton + 1) / 4)}
                    </strong> of <strong className="font-black text-black" style={{ fontSize: isSuperCompact ? "10px" : isCompact ? "13px" : "17px" }}>
                      {labelConfig.palletsCount || Math.ceil(labelConfig.totalCartons / 4)}
                    </strong>
                  </div>
                  <div className="text-gray-800" style={{ fontSize: isSuperCompact ? "8px" : isCompact ? "10px" : "12.5px" }}>
                    No Pcs contained: <strong className="font-black text-black ml-1" style={{ fontSize: isSuperCompact ? "10px" : isCompact ? "13px" : "17px" }}>{poData.totalUnits}</strong>
                  </div>
                </div>

                {/* --- Row 3 Left: Packing List Enclosure --- */}
                <div
                  style={{
                    position: "absolute",
                    top: sep2,
                    left: "2mm",
                    width: "91mm",
                    height: isSuperCompact ? "8mm" : isCompact ? "12mm" : "16mm",
                    boxSizing: "border-box",
                    padding: "1mm 2mm"
                  }}
                  className="flex items-center"
                >
                  <span className="font-bold text-gray-900 leading-tight" style={{ fontSize: isSuperCompact ? "7px" : isCompact ? "8.5px" : "11px" }}>Packing list enclosed in carton/set no:</span>
                </div>

                {/* --- Row 3 Right: Bold Selection --- */}
                <div
                  style={{
                    position: "absolute",
                    top: sep2,
                    left: "97mm",
                    width: "91mm",
                    height: isSuperCompact ? "8mm" : isCompact ? "12mm" : "16mm",
                    boxSizing: "border-box",
                    paddingLeft: "2mm"
                  }}
                  className="flex flex-col justify-center gap-0.5 text-[11px]"
                >
                  <div className="flex items-center justify-between pr-4" style={{ fontSize: isSuperCompact ? "7px" : isCompact ? "8.5px" : "11px" }}>
                    <span>Pre-Ticketed:</span>
                    <span>
                      <span style={{ fontWeight: labelConfig.preTicketed ? "900" : "normal", textDecoration: "none", color: labelConfig.preTicketed ? "black" : "#9ca3af" }}>Yes</span>/
                      <span style={{ fontWeight: !labelConfig.preTicketed ? "900" : "normal", textDecoration: "none", color: !labelConfig.preTicketed ? "black" : "#9ca3af" }}>No</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between pr-4" style={{ fontSize: isSuperCompact ? "7px" : isCompact ? "8.5px" : "11px" }}>
                    <span>Fragile:</span>
                    <span>
                      <span style={{ fontWeight: labelConfig.fragile ? "900" : "normal", textDecoration: "none", color: labelConfig.fragile ? "black" : "#9ca3af" }}>Yes</span>/
                      <span style={{ fontWeight: !labelConfig.fragile ? "900" : "normal", textDecoration: "none", color: !labelConfig.fragile ? "black" : "#9ca3af" }}>No</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between pr-4" style={{ fontSize: isSuperCompact ? "7px" : isCompact ? "8.5px" : "11px" }}>
                    <span>Store Ready:</span>
                    <span>
                      <span style={{ fontWeight: labelConfig.storeReady ? "900" : "normal", textDecoration: "none", color: labelConfig.storeReady ? "black" : "#9ca3af" }}>Yes</span>/
                      <span style={{ fontWeight: !labelConfig.storeReady ? "900" : "normal", textDecoration: "none", color: !labelConfig.storeReady ? "black" : "#9ca3af" }}>No</span>
                    </span>
                  </div>
                </div>

                {/* --- Row 4: Size Breakdown Table --- */}
                {/* Label column */}
                <div
                  style={{
                    position: "absolute",
                    top: sep3,
                    left: 0,
                    width: "40mm",
                    height: isSuperCompact ? "18mm" : isCompact ? "23mm" : "35mm",
                    borderRight: "2px solid black",
                    backgroundColor: "#f9fafb",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxSizing: "border-box",
                    padding: "2mm",
                    textAlign: "center",
                    fontWeight: "bold",
                    fontSize: isSuperCompact ? "7.5px" : isCompact ? "9.5px" : "12px",
                    textTransform: "uppercase"
                  }}
                >
                  Size breakdown
                </div>

                {/* Headers column (Size / Quantity titles) */}
                <div
                  style={{
                    position: "absolute",
                    top: sep3,
                    left: "40mm",
                    width: "15mm",
                    height: isSuperCompact ? "18mm" : isCompact ? "23mm" : "35mm",
                    borderRight: "2px solid black",
                    boxSizing: "border-box"
                  }}
                >
                  {/* Row splitter */}
                  <div style={{ position: "absolute", top: isSuperCompact ? "9mm" : isCompact ? "11.5mm" : "17.5mm", left: 0, width: "15mm", height: "1px", backgroundColor: "black" }} />
                  {/* Titles */}
                  <div style={{ position: "absolute", top: isSuperCompact ? "2mm" : isCompact ? "2.5mm" : "4mm", left: 0, width: "15mm", textAlign: "center", fontSize: isSuperCompact ? "6.5px" : isCompact ? "8px" : "10px", fontWeight: "600", color: "#374151" }}>SIZE</div>
                  <div style={{ position: "absolute", top: isSuperCompact ? "11mm" : isCompact ? "14.5mm" : "22mm", left: 0, width: "15mm", textAlign: "center", fontSize: isSuperCompact ? "6.5px" : isCompact ? "8px" : "10px", fontWeight: "600", color: "#374151" }}>QTY</div>
                </div>

                {/* Grid columns */}
                <div
                  style={{
                    position: "absolute",
                    top: sep3,
                    left: "55mm",
                    width: "135mm",
                    height: isSuperCompact ? "18mm" : isCompact ? "23mm" : "35mm",
                    boxSizing: "border-box"
                  }}
                >
                  {Array.from({ length: 13 }).map((_, colIdx) => {
                    const sizeObj = poData.sizes[colIdx];
                    const leftPos = `${colIdx * colWidthNum}mm`;
                    return (
                      <div
                        key={colIdx}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: leftPos,
                          width: `${colWidthNum}mm`,
                          height: isSuperCompact ? "18mm" : isCompact ? "23mm" : "35mm",
                          boxSizing: "border-box",
                          borderRight: colIdx < 12 ? "1px solid black" : "none"
                        }}
                      >
                        {/* Horizontal divider inside cell */}
                        <div style={{ position: "absolute", top: isSuperCompact ? "9mm" : isCompact ? "11.5mm" : "17.5mm", left: 0, width: `${colWidthNum}mm`, height: "1px", backgroundColor: "black" }} />
                        
                        {!labelConfig.leaveSizesEmpty && sizeObj && (
                          <>
                            {/* Size cell */}
                            <div style={{ position: "absolute", top: isSuperCompact ? "2.5mm" : isCompact ? "3mm" : "4.5mm", left: 0, width: `${colWidthNum}mm`, textAlign: "center", fontSize: isSuperCompact ? "8px" : isCompact ? "10px" : "12.5px", fontWeight: "900" }}>
                              {sizeObj.size}
                            </div>
                            {/* Qty cell */}
                            <div style={{ position: "absolute", top: isSuperCompact ? "11mm" : isCompact ? "14.5mm" : "22.5mm", left: 0, width: `${colWidthNum}mm`, textAlign: "center", fontSize: isSuperCompact ? "7.5px" : isCompact ? "9.5px" : "12px", fontWeight: "600" }}>
                              {sizeObj.quantity}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

              </div>
            );
          };

          if (labelConfig.layoutMode === "4-per-page") {
            const pagesTotal = Math.ceil(labelConfig.totalCartons / 4);
            return Array.from({ length: pagesTotal }).map((_, pageIdx) => {
              const l1 = labelConfig.startingCarton + pageIdx * 4;
              const l2 = labelConfig.startingCarton + pageIdx * 4 + 1;
              const l3 = labelConfig.startingCarton + pageIdx * 4 + 2;
              const l4 = labelConfig.startingCarton + pageIdx * 4 + 3;
              const maxNum = labelConfig.startingCarton + labelConfig.totalCartons - 1;

              return (
                <div
                  key={pageIdx}
                  className="print-page bg-white text-black"
                  style={{
                    position: "relative",
                    width: "210mm",
                    height: "297mm",
                    boxSizing: "border-box",
                    margin: 0,
                    padding: 0,
                    pageBreakAfter: "always"
                  }}
                >
                  {/* Label 1 */}
                  {renderPrintLabelComponent(l1, "8mm", "4-per-page")}

                  {/* Scissors cut line 1 */}
                  {l2 <= maxNum && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          top: "75mm",
                          left: "10mm",
                          width: "190mm",
                          borderTop: "1.5px dashed gray",
                          boxSizing: "border-box"
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "71mm",
                          left: "15mm",
                          fontSize: "7.5px",
                          fontFamily: "monospace",
                          fontStyle: "italic",
                          color: "#4b5563"
                        }}
                      >
                        ✂ Cut along the line
                      </span>
                    </>
                  )}

                  {/* Label 2 */}
                  {l2 <= maxNum && renderPrintLabelComponent(l2, "80mm", "4-per-page")}

                  {/* Scissors cut line 2 */}
                  {l3 <= maxNum && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          top: "147mm",
                          left: "10mm",
                          width: "190mm",
                          borderTop: "1.5px dashed gray",
                          boxSizing: "border-box"
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "143mm",
                          left: "15mm",
                          fontSize: "7.5px",
                          fontFamily: "monospace",
                          fontStyle: "italic",
                          color: "#4b5563"
                        }}
                      >
                        ✂ Cut along the line
                      </span>
                    </>
                  )}

                  {/* Label 3 */}
                  {l3 <= maxNum && renderPrintLabelComponent(l3, "152mm", "4-per-page")}

                  {/* Scissors cut line 3 */}
                  {l4 <= maxNum && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          top: "219mm",
                          left: "10mm",
                          width: "190mm",
                          borderTop: "1.5px dashed gray",
                          boxSizing: "border-box"
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "215mm",
                          left: "15mm",
                          fontSize: "7.5px",
                          fontFamily: "monospace",
                          fontStyle: "italic",
                          color: "#4b5563"
                        }}
                      >
                        ✂ Cut along the line
                      </span>
                    </>
                  )}

                  {/* Label 4 */}
                  {l4 <= maxNum && renderPrintLabelComponent(l4, "224mm", "4-per-page")}
                </div>
              );
            });
          } else if (labelConfig.layoutMode === "3-per-page") {
            const pagesTotal = Math.ceil(labelConfig.totalCartons / 3);
            return Array.from({ length: pagesTotal }).map((_, pageIdx) => {
              const l1 = labelConfig.startingCarton + pageIdx * 3;
              const l2 = labelConfig.startingCarton + pageIdx * 3 + 1;
              const l3 = labelConfig.startingCarton + pageIdx * 3 + 2;
              const maxNum = labelConfig.startingCarton + labelConfig.totalCartons - 1;

              return (
                <div
                  key={pageIdx}
                  className="print-page bg-white text-black"
                  style={{
                    position: "relative",
                    width: "210mm",
                    height: "297mm",
                    boxSizing: "border-box",
                    margin: 0,
                    padding: 0,
                    pageBreakAfter: "always"
                  }}
                >
                  {/* Label 1 */}
                  {renderPrintLabelComponent(l1, "10mm", "3-per-page")}

                  {/* Scissors cut line 1 */}
                  {l2 <= maxNum && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          top: "100mm",
                          left: "10mm",
                          width: "190mm",
                          borderTop: "1.5px dashed gray",
                          boxSizing: "border-box"
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "96mm",
                          left: "15mm",
                          fontSize: "8.5px",
                          fontFamily: "monospace",
                          fontStyle: "italic",
                          color: "#4b5563"
                        }}
                      >
                        ✂ Cut along the line
                      </span>
                    </>
                  )}

                  {/* Label 2 */}
                  {l2 <= maxNum && renderPrintLabelComponent(l2, "105mm", "3-per-page")}

                  {/* Scissors cut line 2 */}
                  {l3 <= maxNum && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          top: "195mm",
                          left: "10mm",
                          width: "190mm",
                          borderTop: "1.5px dashed gray",
                          boxSizing: "border-box"
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "191mm",
                          left: "15mm",
                          fontSize: "8.5px",
                          fontFamily: "monospace",
                          fontStyle: "italic",
                          color: "#4b5563"
                        }}
                      >
                        ✂ Cut along the line
                      </span>
                    </>
                  )}

                  {/* Label 3 */}
                  {l3 <= maxNum && renderPrintLabelComponent(l3, "200mm", "3-per-page")}
                </div>
              );
            });
          } else {
            const pagesTotal = Math.ceil(labelConfig.totalCartons / 2);
            return Array.from({ length: pagesTotal }).map((_, pageIdx) => {
              const topNum = labelConfig.startingCarton + pageIdx * 2;
              const bottomNum = labelConfig.startingCarton + pageIdx * 2 + 1;
              const maxNum = labelConfig.startingCarton + labelConfig.totalCartons - 1;

              return (
                <div
                  key={pageIdx}
                  className="print-page bg-white text-black"
                  style={{
                    position: "relative",
                    width: "210mm",
                    height: "297mm",
                    boxSizing: "border-box",
                    margin: 0,
                    padding: 0,
                    pageBreakAfter: "always"
                  }}
                >
                  {/* Top Label */}
                  {renderPrintLabelComponent(topNum, "10mm", "2-per-page")}

                  {/* Scissors cut line */}
                  {bottomNum <= maxNum && (
                    <>
                      <div
                        style={{
                          position: "absolute",
                          top: "147mm",
                          left: "10mm",
                          width: "190mm",
                          borderTop: "1.5px dashed gray",
                          boxSizing: "border-box"
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "142mm",
                          left: "15mm",
                          fontSize: "10px",
                          fontFamily: "monospace",
                          fontStyle: "italic",
                          color: "#4b5563"
                        }}
                      >
                        ✂ Cut along the line
                      </span>
                    </>
                  )}

                  {/* Bottom Label */}
                  {bottomNum <= maxNum && renderPrintLabelComponent(bottomNum, "157mm", "2-per-page")}
                </div>
              );
            });
          }
        })()}
      </div>

    </div>
  );
}
