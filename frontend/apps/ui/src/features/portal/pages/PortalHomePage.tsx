import classes from "@/features/portal/homePage.module.css"
import {
  canUseBlock,
  canUseJump,
  type HomeAccess
} from "@/features/portal/home/homeCatalog"
import {HomeBlock} from "@/features/portal/home/HomeBlocks"
import {
  HomeCustomizeModal,
  JumpFace
} from "@/features/portal/home/HomeCustomizeModal"
import {
  loadHomeLayout,
  saveHomeLayout,
  type HomeLayout
} from "@/features/portal/home/homeLayout"
import {useHomeTargets} from "@/features/portal/home/homeTargets"
import {jumpHref} from "@/features/portal/home/jumpHref"
import {PORTAL_VIEW} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"
import type {UserDetails} from "@/types"
import {Loader} from "@mantine/core"
import {IconAdjustments} from "@tabler/icons-react"
import {useEffect, useMemo, useState} from "react"
import {useSelector} from "react-redux"
import {Link} from "react-router-dom"
import {useTranslation} from "react-i18next"

export default function PortalHomePage() {
  const {t} = useTranslation()
  const user = useSelector(selectCurrentUser) as UserDetails | null
  const scopes = user?.scopes ?? []
  const canBrowse = scopes.includes(PORTAL_VIEW) || Boolean(user?.is_superuser)
  const {loading, targets} = useHomeTargets(canBrowse)
  const [layout, setLayout] = useState<HomeLayout>(() => loadHomeLayout(user?.id))
  const [customize, setCustomize] = useState(false)

  useEffect(() => {
    setLayout(loadHomeLayout(user?.id))
  }, [user?.id])

  const access = useMemo<HomeAccess>(
    () => ({
      scopes,
      isSuperuser: Boolean(user?.is_superuser),
      hasPortal: Boolean(targets.catalogId),
      hasMsp: Boolean(targets.mspPath),
      hasStands: Boolean(targets.standsPath),
      hasQa: Boolean(targets.qaPath)
    }),
    [scopes, targets, user?.is_superuser]
  )

  const jumps = layout.jumps.filter(
    id => canUseJump(id, access) && jumpHref(id, targets)
  )
  const blocks = layout.blocks.filter(id => canUseBlock(id, access))

  const update = (next: HomeLayout) => {
    setLayout(next)
    if (user?.id) {
      saveHomeLayout(user.id, next)
    }
  }

  if (loading) {
    return <Loader />
  }

  return (
    <div className={classes.page}>
      <div className={classes.scroll} style={{padding: "16px 20px 28px"}}>
        <div className={classes.head}>
          <h1>{t("portal.home")}</h1>
          <button
            type="button"
            className={classes.tune}
            onClick={() => setCustomize(true)}
          >
            <IconAdjustments size={16} stroke={1.8} />
            {t("home.customize")}
          </button>
        </div>

        {jumps.length > 0 ? (
          <div className={classes.jumps}>
            {jumps.map(id => {
              const href = jumpHref(id, targets)
              if (!href) {
                return null
              }
              return (
                <Link key={id} className={classes.jump} to={href} data-home-jump={id}>
                  <JumpFace id={id} />
                </Link>
              )
            })}
          </div>
        ) : (
          <div className={classes.empty}>{t("home.customize_empty_jumps")}</div>
        )}

        {blocks.length > 0 ? (
          <div className={classes.cols}>
            {blocks.map(id => (
              <HomeBlock key={id} id={id} targets={targets} />
            ))}
          </div>
        ) : (
          <div className={classes.empty}>{t("home.customize_empty_blocks")}</div>
        )}
      </div>
      <HomeCustomizeModal
        opened={customize}
        layout={layout}
        access={access}
        targets={targets}
        onClose={() => setCustomize(false)}
        onChange={update}
      />
    </div>
  )
}
