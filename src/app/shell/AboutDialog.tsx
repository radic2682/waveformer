import { Dialog } from './Dialog'
import pkg from '../../../package.json'
import { useT } from '../../i18n/react'
import { isDesktop } from '../../bridge/window'

export const REPO_URL = 'https://github.com/radic2682/waveformer'
export const BLOG_URL = 'https://sunhong.dev'

function Link({ href, onNotify }: { href: string; onNotify: (msg: string) => void }) {
  const t = useT()
  return (
    <a
      className="set-link"
      href={href}
      target="_blank"
      rel="noreferrer"
      title={isDesktop() ? t('set.linkCopyTip') : t('set.linkOpenTip')}
      onClick={(e) => {
        if (!isDesktop()) return
        e.preventDefault()
        void navigator.clipboard.writeText(href).then(() => onNotify(t('set.linkCopied')), () => undefined)
      }}
    >
      {href.replace('https://', '')}
    </a>
  )
}

/** App name, version, license and links. */
export function AboutDialog({ onNotify, onClose }: { onNotify: (msg: string) => void; onClose: () => void }) {
  const t = useT()
  return (
    <Dialog title={t('set.about')} width={380} onClose={onClose}>
      <div className="about-head">
        <img src="/logo-large.png" alt="" width={56} height={56} className="about-icon" />
        <div>
          <div className="about-name">Waveformer</div>
          <div className="about-tag">{t('st.about.tagline')}</div>
        </div>
      </div>
      <div className="about">
        <div className="about-row">
          <span>{t('set.version')}</span>
          <span>{pkg.version}</span>
        </div>
        <div className="about-row">
          <span>{t('set.license')}</span>
          <span>MIT</span>
        </div>
        <div className="about-row">
          <span>GitHub</span>
          <Link href={REPO_URL} onNotify={onNotify} />
        </div>
        <div className="about-row">
          <span>{t('set.blog')}</span>
          <Link href={BLOG_URL} onNotify={onNotify} />
        </div>
      </div>
    </Dialog>
  )
}
