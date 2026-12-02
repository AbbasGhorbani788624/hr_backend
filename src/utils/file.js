import fs from "fs/promises";

export const deleteFile = async (filePath) => {
  try {
    await fs.unlink(filePath);
  } catch (error) {
    console.log("File delete error:", error.message);
  }
};
