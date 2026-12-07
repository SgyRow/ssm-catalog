import {isEmptyMspBody} from "@/features/msp/html"
import type {MspSectionInput} from "@/features/msp/mspApiSlice"

/** One section row while creating or editing a single measure. */
export type MeasureSectionDraft = {
  key: string
  type_section_id: string | null
  title: string
  body: string
  hidden: boolean
}

export function newMeasureSectionKey(): string {
  return `new-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function blankMeasureSection(): MeasureSectionDraft {
  return {
    key: newMeasureSectionKey(),
    type_section_id: null,
    title: "",
    body: "",
    hidden: false
  }
}

export function moveMeasureSection(
  items: MeasureSectionDraft[],
  index: number,
  dir: -1 | 1
): MeasureSectionDraft[] {
  const target = index + dir
  if (target < 0 || target >= items.length) {
    return items
  }
  const next = [...items]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  return next
}

/** A new section that has text but no title cannot be saved. */
export function draftHasUntitledContent(drafts: MeasureSectionDraft[]): boolean {
  return drafts.some(
    field =>
      !field.title.trim() &&
      !field.type_section_id &&
      !isEmptyMspBody(field.body)
  )
}

/**
 * Payload for this measure only. Blank rows are dropped. ``persist`` keeps
 * a titled section even when its text is still empty, so the list (order,
 * additions, removals) survives a reload and does not leak to other measures.
 */
export function draftsToInputs(drafts: MeasureSectionDraft[]): MspSectionInput[] {
  const inputs: MspSectionInput[] = []
  for (const field of drafts) {
    const title = field.title.trim()
    const body = field.body ?? ""
    if (!title && isEmptyMspBody(body)) {
      continue
    }
    if (!title && !field.type_section_id) {
      continue
    }
    inputs.push({
      type_section_id: field.type_section_id,
      title,
      body,
      hidden: field.hidden,
      persist: true
    })
  }
  return inputs
}
