import classes from "@/features/portal/homePage.module.css"
import {
  BLOCK_CATALOG,
  JUMP_CATALOG,
  canUseBlock,
  canUseJump,
  orderedBlocks,
  orderedJumps,
  type HomeAccess
} from "@/features/portal/home/homeCatalog"
import {
  defaultHomeLayout,
  moveVisible,
  type HomeLayout,
  type JumpId
} from "@/features/portal/home/homeLayout"
import type {HomeTargets} from "@/features/portal/home/homeTargets"
import {jumpHref} from "@/features/portal/home/jumpHref"
import {ActionIcon, Modal} from "@mantine/core"
import {IconArrowDown, IconArrowUp, IconX} from "@tabler/icons-react"
import {useTranslation} from "react-i18next"

export function HomeCustomizeModal({
  opened,
  layout,
  access,
  targets,
  onClose,
  onChange
}: {
  opened: boolean
  layout: HomeLayout
  access: HomeAccess
  targets: HomeTargets
  onClose: () => void
  onChange: (layout: HomeLayout) => void
}) {
  const {t} = useTranslation()
  const visibleJumps = layout.jumps.filter(
    id => canUseJump(id, access) && jumpHref(id, targets)
  )
  const visibleBlocks = layout.blocks.filter(id => canUseBlock(id, access))
  const spareJumps = orderedJumps().filter(
    id => canUseJump(id, access) && jumpHref(id, targets) && !layout.jumps.includes(id)
  )
  const spareBlocks = orderedBlocks().filter(
    id => canUseBlock(id, access) && !layout.blocks.includes(id)
  )

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("home.customize_title")}
      size="xl"
    >
      <section className={classes.tuneSection}>
        <h3>{t("home.customize_jumps")}</h3>
        <p>{t("home.customize_jumps_hint")}</p>
        <OrderList
          ids={visibleJumps}
          label={id => t(JUMP_CATALOG[id].titleKey)}
          onUp={id =>
            onChange({
              ...layout,
              jumps: moveVisible(layout.jumps, id, -1, visibleJumps)
            })
          }
          onDown={id =>
            onChange({
              ...layout,
              jumps: moveVisible(layout.jumps, id, 1, visibleJumps)
            })
          }
          onRemove={id =>
            onChange({...layout, jumps: layout.jumps.filter(item => item !== id)})
          }
        />
        <h4>{t("home.customize_available")}</h4>
        {spareJumps.length === 0 ? (
          <p className={classes.tuneNote}>{t("home.customize_all_added")}</p>
        ) : (
          <div className={classes.pickJumps}>
            {spareJumps.map(id => (
              <button
                key={id}
                type="button"
                className={classes.jump}
                onClick={() => onChange({...layout, jumps: [...layout.jumps, id]})}
              >
                <JumpFace id={id} />
              </button>
            ))}
          </div>
        )}
      </section>

      <section className={classes.tuneSection}>
        <h3>{t("home.customize_blocks")}</h3>
        <p>{t("home.customize_blocks_hint")}</p>
        <OrderList
          ids={visibleBlocks}
          label={id => t(BLOCK_CATALOG[id].titleKey)}
          onUp={id =>
            onChange({
              ...layout,
              blocks: moveVisible(layout.blocks, id, -1, visibleBlocks)
            })
          }
          onDown={id =>
            onChange({
              ...layout,
              blocks: moveVisible(layout.blocks, id, 1, visibleBlocks)
            })
          }
          onRemove={id =>
            onChange({...layout, blocks: layout.blocks.filter(item => item !== id)})
          }
        />
        <h4>{t("home.customize_available")}</h4>
        {spareBlocks.length === 0 ? (
          <p className={classes.tuneNote}>{t("home.customize_all_added")}</p>
        ) : (
          <div className={classes.pickBlocks}>
            {spareBlocks.map(id => {
              const meta = BLOCK_CATALOG[id]
              const Icon = meta.icon
              return (
                <button
                  key={id}
                  type="button"
                  className={classes.pickCard}
                  onClick={() =>
                    onChange({...layout, blocks: [...layout.blocks, id]})
                  }
                >
                  <span className={classes.pickCardTitle}>
                    <Icon size={18} stroke={1.8} />
                    {t(meta.titleKey)}
                  </span>
                  <span className={classes.pickCardText}>{t(meta.textKey)}</span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      <div className={classes.tuneFooter}>
        <button
          type="button"
          className={classes.tuneReset}
          onClick={() => onChange(defaultHomeLayout())}
        >
          {t("home.customize_reset")}
        </button>
      </div>
    </Modal>
  )
}

export function JumpFace({id}: {id: JumpId}) {
  const {t} = useTranslation()
  const meta = JUMP_CATALOG[id]
  const Icon = meta.icon
  return (
    <>
      <span className={classes.mark}>
        <Icon size={18} stroke={1.8} />
      </span>
      <span>
        <span className={classes.jumpTitle}>{t(meta.titleKey)}</span>
        <span className={classes.jumpSub}>{t(meta.textKey)}</span>
      </span>
    </>
  )
}

function OrderList<T extends string>({
  ids,
  label,
  onUp,
  onDown,
  onRemove
}: {
  ids: T[]
  label: (id: T) => string
  onUp: (id: T) => void
  onDown: (id: T) => void
  onRemove: (id: T) => void
}) {
  const {t} = useTranslation()
  if (ids.length === 0) {
    return <p className={classes.tuneNote}>{t("home.customize_empty")}</p>
  }
  return (
    <ol className={classes.orderList}>
      {ids.map((id, index) => (
        <li key={id}>
          <span>{label(id)}</span>
          <span className={classes.orderActions}>
            <ActionIcon
              variant="subtle"
              aria-label={t("home.customize_up")}
              disabled={index === 0}
              onClick={() => onUp(id)}
            >
              <IconArrowUp size={16} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              aria-label={t("home.customize_down")}
              disabled={index === ids.length - 1}
              onClick={() => onDown(id)}
            >
              <IconArrowDown size={16} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label={t("home.customize_remove")}
              onClick={() => onRemove(id)}
            >
              <IconX size={16} />
            </ActionIcon>
          </span>
        </li>
      ))}
    </ol>
  )
}
