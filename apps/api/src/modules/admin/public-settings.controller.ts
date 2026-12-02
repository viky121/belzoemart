import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  DELIVERY_ESTIMATE_KEY,
  MOBILE_HOME_KEY,
  homeSectionSchema,
  sanitizeDeliveryEstimate,
  sanitizeHomeContent,
  sanitizeHomeLayout,
  sanitizeMobileHome,
  sanitizeTracking,
  TRACKING_SETTING_KEY,
  type HomeLayoutItem,
  type TrackingConfig,
  type HomeSection,
  type MobileHome,
} from '@belzo/shared';
import { Public } from '../../common/auth/public.decorator';
import { appTrackingEnabled, SERVER_TRACKING_KEY, serverTrackingReady } from '../tracking/server-tracking';
import { SettingsService } from './settings.service';

const THEMES = ['classic', 'emart'];

/**
 * Public storefront settings (whitelisted). Exposes only presentation settings
 * the web app needs at render time: the active theme plus the admin-editable
 * home-page and footer content (stored as JSON under `home_content` /
 * `footer_content`). The web app merges these over its built-in defaults.
 */
@ApiTags('public-settings')
@Controller('settings')
export class PublicSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get('public')
  async publicSettings(): Promise<{
    theme: string;
    home: unknown;
    footer: unknown;
    sections: HomeSection[] | null;
    mobileHome: MobileHome;
    /** Saved order of the website home sections (empty = the default order). */
    homeLayout: HomeLayoutItem[];
    /** Analytics / ad-pixel IDs (Admin → Settings → Tracking). Empty strings = off. */
    tracking: TrackingConfig;
    /** True when the mobile app should send its events to POST /tracking/events (an ID and a server-side secret are set). */
    appTracking: boolean;
    /** Home delivery time the shop promises, e.g. "3–5 days" (Admin → Settings → Orders & delivery). */
    deliveryEstimate: string;
  }> {
    const [theme, emartHome, classicHome, footer, sections, mobileHome, homeLayout, tracking, serverTracking, deliveryEstimate] = await Promise.all([
      this.settings.get<string>('theme'),
      this.settings.get<unknown>('home_content'),
      this.settings.get<unknown>('home_content.classic'),
      this.settings.get<object>('footer_content'),
      this.settings.get<unknown>('home.sections'),
      this.settings.get<unknown>(MOBILE_HOME_KEY),
      this.settings.get<unknown>('home.layout'),
      this.settings.get<unknown>(TRACKING_SETTING_KEY),
      this.settings.get<unknown>(SERVER_TRACKING_KEY),
      this.settings.get<unknown>(DELIVERY_ESTIMATE_KEY),
    ]);
    // Per-section sanitize: drop invalid entries, keep valid ones (with zod
    // defaults applied), cap at 24. Return null only when nothing valid remains
    // so the storefront falls back to its built-in default sections.
    const raw = Array.isArray(sections) ? sections : [];
    const valid = raw
      .map((s) => homeSectionSchema.safeParse(s))
      .filter((r): r is { success: true; data: HomeSection } => r.success)
      .map((r) => r.data)
      .slice(0, 24);
    // Home content is theme-scoped: serve the active theme's home only (the web
    // only ever needs one), already sanitized. eMart lives under the legacy
    // `home_content` key; classic under the new `home_content.classic` key.
    const active = theme && THEMES.includes(theme) ? theme : 'classic';
    const rawHome = active === 'emart' ? emartHome : classicHome;
    return {
      theme: active,
      home: sanitizeHomeContent(rawHome),
      footer: footer ?? null,
      sections: valid.length > 0 ? valid : null,
      // Mobile app home config (admin "Mobile" module), sanitized per element.
      mobileHome: sanitizeMobileHome(mobileHome),
      homeLayout: sanitizeHomeLayout(homeLayout),
      // Only validated IDs are served; the web builds the loader code from them.
      tracking: sanitizeTracking(tracking),
      appTracking: appTrackingEnabled(serverTrackingReady(sanitizeTracking(tracking), serverTracking)),
      deliveryEstimate: sanitizeDeliveryEstimate(deliveryEstimate),
    };
  }

  /**
   * Public serviceability check for a PIN code. `configured` is false when no
   * serviceable list is set (delivery open everywhere). When a PIN is passed,
   * `serviceable` reflects whether we deliver there.
   */
  @Public()
  @Get('serviceability')
  async serviceability(
    @Query('pincode') pincode?: string,
  ): Promise<{ serviceable: boolean; configured: boolean }> {
    const raw = await this.settings.get<unknown>('shipping.serviceablePincodes');
    const list = Array.isArray(raw) ? raw.map((p) => String(p).trim()).filter(Boolean) : [];
    const pin = (pincode ?? '').trim();
    const configured = list.length > 0;
    const serviceable = !configured ? true : pin.length > 0 && list.includes(pin);
    return { serviceable, configured };
  }
}
