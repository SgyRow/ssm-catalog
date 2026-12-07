import {isEmptyMspBody} from "@/features/msp/html"
import {MspRichTextEditor} from "@/features/msp/MspRichText"
import {
  blankMeasureSection,
  moveMeasureSection,
  type MeasureSectionDraft
} from "@/features/msp/measureSectionDraft"
import {Accordion, ActionIcon, Button, Group, Stack, Switch, Text, TextInput} from "@mantine/core"
import {IconChevronDown, IconChevronUp, IconPlus, IconTrash} from "@tabler/icons-react"
import {useState} from "react"
import {useTranslation} from "react-i18next"

import classes from "./MspView.module.css"

/**
 * Section list of one measure: rename, reorder, add and delete.
 * The parent owns the draft; nothing here writes the measure type.
 */
export default function MeasureSectionEditor({
  drafts,
  onChange
}: {
  drafts: MeasureSectionDraft[]
  onChange: (next: MeasureSectionDraft[]) => void
}) {
  const {t} = useTranslation()
  const [opened, setOpened] = useState<string[]>([])

  const patch = (key: string, partial: Partial<MeasureSectionDraft>) => {
    onChange(drafts.map(field => (field.key === key ? {...field, ...partial} : field)))
  }

  const addAt = (index: number) => {
    const row = blankMeasureSection()
    const next = [...drafts]
    next.splice(index, 0, row)
    onChange(next)
    setOpened(prev => (prev.includes(row.key) ? prev : [...prev, row.key]))
  }

  return (
    <Stack gap="sm">
      <Text size="xs" c="dimmed">
        {t("msp.form.rename_hint")}
      </Text>
      <Accordion
        multiple
        value={opened}
        onChange={setOpened}
        chevronPosition="left"
        variant="separated"
      >
        {drafts.map((field, index) => {
          const title = field.title.trim()
          return (
            <Accordion.Item key={field.key} value={field.key}>
              <div className={classes.sectionHead}>
                <Accordion.Control>
                  <Group justify="space-between" wrap="nowrap" gap="sm">
                    <Text size="sm" fw={600}>
                      {title || t("msp.form.new_section")}
                    </Text>
                    {isEmptyMspBody(field.body) ? (
                      <Text size="xs" c="dimmed">
                        {t("msp.form.empty_section")}
                      </Text>
                    ) : field.hidden ? (
                      <Text size="xs" c="dimmed">
                        {t("msp.form.hidden_section")}
                      </Text>
                    ) : (
                      <Text size="xs" c="dimmed">
                        {t("msp.form.filled_section")}
                      </Text>
                    )}
                  </Group>
                </Accordion.Control>
                <div className={classes.sectionActions}>
                  <ActionIcon
                    variant="subtle"
                    onClick={() => addAt(index + 1)}
                    aria-label={t("msp.types.insert_after")}
                  >
                    <IconPlus size={16} />
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    disabled={index === 0}
                    onClick={() => onChange(moveMeasureSection(drafts, index, -1))}
                    aria-label={t("msp.types.move_up")}
                  >
                    <IconChevronUp size={16} />
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    disabled={index === drafts.length - 1}
                    onClick={() => onChange(moveMeasureSection(drafts, index, 1))}
                    aria-label={t("msp.types.move_down")}
                  >
                    <IconChevronDown size={16} />
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    onClick={() => onChange(drafts.filter(row => row.key !== field.key))}
                    aria-label={t("msp.types.delete_section")}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                </div>
              </div>
              <Accordion.Panel>
                <TextInput
                  label={t("msp.form.section_title")}
                  value={field.title}
                  onChange={e => patch(field.key, {title: e.target.value})}
                  mb="xs"
                />
                <Group mb="xs">
                  <Switch
                    size="sm"
                    label={t("msp.form.visible")}
                    labelPosition="right"
                    checked={field.hidden}
                    onChange={e => patch(field.key, {hidden: e.target.checked})}
                  />
                </Group>
                <MspRichTextEditor
                  value={field.body}
                  placeholder={t("msp.form.body_placeholder")}
                  onChange={html => patch(field.key, {body: html})}
                />
              </Accordion.Panel>
            </Accordion.Item>
          )
        })}
      </Accordion>
      <Button
        size="xs"
        variant="light"
        leftSection={<IconPlus size={14} />}
        onClick={() => addAt(drafts.length)}
      >
        {t("msp.types.form.add_section")}
      </Button>
    </Stack>
  )
}
