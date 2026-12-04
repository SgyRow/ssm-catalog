import {Tooltip} from "@mantine/core"

import classes from "./Tags.module.css"

type TagChip = {
  name: string
  bg_color?: string
  fg_color?: string
}

type Args = {
  tags: Array<TagChip>
  maxItems?: number
}

export default function Tags({tags, maxItems = 2}: Args) {
  if (!tags.length) {
    return null
  }

  const visible = tags.slice(0, maxItems)
  const hidden = tags.slice(maxItems)

  return (
    <div className={classes.tags}>
      {visible.map(tag => (
        <Tooltip key={tag.name} label={tag.name} withArrow openDelay={400}>
          <span
            className={classes.chip}
            style={{
              backgroundColor: tag.bg_color || "#e7e5e4",
              color: tag.fg_color || "#1c1917"
            }}
          >
            {tag.name}
          </span>
        </Tooltip>
      ))}
      {hidden.length > 0 ? (
        <Tooltip label={hidden.map(tag => tag.name).join(", ")} withArrow openDelay={300}>
          <span className={classes.more}>+{hidden.length}</span>
        </Tooltip>
      ) : null}
    </div>
  )
}
