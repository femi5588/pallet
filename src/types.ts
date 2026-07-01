/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface POSize {
  size: string;
  quantity: number;
}

export interface POData {
  poNumber: string;
  departmentNumber: string;
  totalUnits: number;
  sizes: POSize[];
}

export interface LabelConfig {
  startingCarton: number;
  totalCartons: number;
  preTicketed: boolean;
  fragile: boolean;
  storeReady: boolean;
  leaveSizesEmpty: boolean;
  palletsCount?: number;
  layoutMode?: "2-per-page" | "3-per-page" | "4-per-page";
}
