import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { ScheduleData } from "@/lib/types"

const LIVE_BLOB_PATH = "schedule/live.json"

function getBlobAccess(): "private" | "public" {
  return process.env.BLOB_STORE_ACCESS === "public" ? "public" : "private"
}

async function loadBlobModule() {
  return import("@vercel/blob")
}

export function isLiveScheduleStorageConfigured(): boolean {
  return Boolean(process.env.SCHEDULE_DATA_DIR || process.env.BLOB_READ_WRITE_TOKEN)
}

export async function getLiveSchedule(): Promise<ScheduleData | null> {
  const dataDirectory = process.env.SCHEDULE_DATA_DIR
  if (dataDirectory) {
    const json = await readFile(join(dataDirectory, "live.json"), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null
        throw error
      },
    )
    return json === null ? null : (JSON.parse(json) as ScheduleData)
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return null
  }

  try {
    const { get } = await loadBlobModule()
    const result = await get(LIVE_BLOB_PATH, {
      access: getBlobAccess(),
    })

    if (!result || result.statusCode !== 200 || !result.stream) {
      return null
    }

    const text = await new Response(result.stream).text()
    return JSON.parse(text) as ScheduleData
  } catch (error) {
    console.error("getLiveSchedule failed:", error)
    return null
  }
}

export async function saveLiveSchedule(data: ScheduleData): Promise<void> {
  const dataDirectory = process.env.SCHEDULE_DATA_DIR
  if (dataDirectory) {
    await mkdir(dataDirectory, { recursive: true })
    const temporaryFile = join(dataDirectory, `live-${randomUUID()}.tmp`)
    try {
      await writeFile(temporaryFile, JSON.stringify(data), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      })
      await rename(temporaryFile, join(dataDirectory, "live.json"))
    } finally {
      await rm(temporaryFile, { force: true }).catch((error) => {
        console.error("Failed to clean up temporary schedule file:", error)
      })
    }
    return
  }

  const { put } = await loadBlobModule()

  await put(LIVE_BLOB_PATH, JSON.stringify(data), {
    access: getBlobAccess(),
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}
