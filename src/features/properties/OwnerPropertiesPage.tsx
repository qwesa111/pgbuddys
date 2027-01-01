import { PropertyModulePreview } from './PropertyModulePreview';
import { ServiceTimingEditor } from './ServiceTimingEditor';
import { FoodEmptyState, FoodSectionHeading, FoodCardTitle, FoodMealEditorFrame, FoodFacilityHeading, FoodMealIcon, FoodWeeklyPreview } from './FoodMenuPresentation';
import { MenuDishEditor } from './MenuDishEditor';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams, useParams } from 'react-router-dom';
import {
  Eye,
  Save,
  CalendarDays,
  Send,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  BedDouble,
  Building2,
  Camera,
  Armchair,
  Cigarette,
  CookingPot,
  DoorOpen,
  House,
  LayoutGrid,
  Moon,
  Music,
  Paintbrush,
  PawPrint,
  PlugZap,
  Refrigerator,
  ShowerHead,
  Utensils,
  QrCode,
  Crosshair,
  UserRound,
  Phone,
  Bath,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  ClipboardList,
  Droplets,
  GlassWater,
  ImagePlus,
  Loader2,
  MapPinned,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Users,
  Truck,
  Wallet,
  WashingMachine,
  Wifi,
  Wine,
  Wrench,
  Zap,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { getOwnerIdentity } from '../onboarding/ownerIdentityApi';
import { TenantPhotoCompressorModal } from '../onboarding/TenantPhotoCompressorModal';
import { PropertyMap } from './LazyPropertyMap';
import {
  archiveProperty,
  confirmPhotoUpload,
  createPhotoUploadUrl,
  deletePhoto,
  findOwnerDraftByRequest,
  listAmenities,
  listNearbyFacilities,
  listOwnerProperties,
  listOwnerPropertySummaries,
  PropertyFunctionError,
  PropertyDraftValidationError,
  PropertyAmenityOption,
  PropertyAmenitySettings,
  PropertyDraftData,
  InitialPropertyRegistrationData,
  OwnerPropertyModuleName,
  PropertyFoodMenuEntry,
  PropertyMealType,
  PropertyNearbyFacility,
  PropertyNearbyFacilityOption,
  PropertyPhoto,
  PropertyRecord,
  PropertyRules,
  PropertyServiceTiming,
  getOwnerPropertyModule,
  saveOwnerPropertyModule,
  putImageWithProgress,
  savePropertyDraft,
  submitProperty,
  updatePropertyPhotos,
  getPrivatePhotoUrl,
  getPrivatePhotoUrls,
  getOwnerPropertyRevisionStatus,
} from './propertyApi';
import { preparePropertyImage } from './propertyImages';
import { applyDefaultMealTimings, createDefaultFoodMenu, MEAL_TYPES, normalizeMenu, updateFoodMenuEntry } from './propertyMenu';
import {
  NEARBY_FACILITY_DISTANCE_OPTIONS,
  updateNearbyFacilityDistance,
} from './propertyNearbyFacilities';
import {
  AMENITY_CATEGORY_LABELS,
  ESSENTIAL_AMENITY_CODE_SET,
  removeAmenitySettings,
  updateAmenitySetting,
} from './propertyAmenities';
import { AmenitySettingsFields } from './AmenitySettingsFields';
import { MenuCopyControls } from './MenuCopyControls';
import { PropertyDialog, propertyDialogButton } from './PropertyDialog';
import { PropertySubmissionReview } from './PropertySubmissionReview';
import { PropertyQrDialog } from './PropertyQrDialog';
import { HomeEntranceContext, HomeSection, HomeText } from '../../pages/tenant/tenantHomeMotion';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Skeleton, AnimatedProgressBar } from '../../components/ui/AnimationAndSkeleton';
import { readablePropertyValue } from './ownerPropertyPresentation';
import '../../pages/tenant/tenantHome.css';
import './ownerPropertyManagement.css';

type PhotoState = 'QUEUED' | 'PROCESSING' | 'UPLOADING' | 'CONFIRMING' | 'VERIFIED' | 'FAILED';
const PHOTO_UPLOAD_CONCURRENCY = 3;
const WIZARD_STORAGE_PREFIX = 'pgfinder-owner-property-wizard:v1:';
const PROPERTY_PAGE_SIZE = 20;
const PROPERTY_STATUS_FILTERS = [
  ['ALL', 'All'],
  ['APPROVED', 'Approved'],
  ['PENDING', 'Pending'],
  ['DRAFT', 'Draft'],
  ['CORRECTIONS_REQUIRED', 'Corrections Required'],
  ['REJECTED', 'Rejected'],
] as const;
type PropertyStatusFilterKey = (typeof PROPERTY_STATUS_FILTERS)[number][0];
type PropertyBooleanRuleKey = {
  [Key in keyof PropertyRules]-?: PropertyRules[Key] extends boolean | undefined ? Key : never
}[keyof PropertyRules] & string;

const BASIC_RULE_TOGGLES: Array<{ key: PropertyBooleanRuleKey; label: string; icon: LucideIcon }> = [
  { key: 'inRoomCookingAllowed', label: 'In-room cooking allowed', icon: CookingPot },
  { key: 'smokingAllowed', label: 'Smoking allowed', icon: Cigarette },
  { key: 'alcoholAllowed', label: 'Alcohol allowed', icon: Wine },
  { key: 'petsAllowed', label: 'Pets allowed', icon: PawPrint },
];
const STAY_RULE_TOGGLES: Array<{ key: PropertyBooleanRuleKey; label: string; icon: LucideIcon }> = [
  { key: 'nightShiftAccommodation', label: 'Night-shift accommodation', icon: Moon },
  { key: 'familyVisitors', label: 'Family visitors', icon: Users },
  { key: 'visitorRegistration', label: 'Visitor registration', icon: ClipboardList },
  { key: 'foodDeliveryAllowed', label: 'Food delivery', icon: Truck },
  { key: 'personalRefrigeratorAllowed', label: 'Personal refrigerator', icon: Refrigerator },
  { key: 'personalAppliancesAllowed', label: 'Personal appliances', icon: PlugZap },
  { key: 'roomSharingChangesAllowed', label: 'Room-sharing changes', icon: Users },
  { key: 'loudMusicAllowed', label: 'Loud music', icon: Music },
  { key: 'roomDecorationsAllowed', label: 'Room decorations', icon: Paintbrush },
];
const CHARGE_MODE_OPTIONS = [
  { value: null, label: 'Not specified' },
  { value: 'INCLUDED', label: 'Included' },
  { value: 'SEPARATE', label: 'Separate' },
] as const;
// UI-only return state, scoped to the signed-in owner; no property records are cached here.
const propertyListingViews = new Map<string, { search: string; status: PropertyStatusFilterKey; page: number; scrollTop: number }>();

const AMENITY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  wifi: Wifi,
  zap: Zap,
  'power-backup': Zap,
  droplets: Droplets,
  'glass-water': GlassWater,
  tv: Tv,
  television: Tv,
  bath: Bath,
  'shower-head': ShowerHead,
  'washing-machine': WashingMachine,
  'shield-check': ShieldCheck,
  bed: BedDouble,
  'bed-double': BedDouble,
  building: Building2,
  'building-2': Building2,
  utensils: Utensils,
  'cooking-pot': CookingPot,
};
const FACILITY_CATEGORY_ICONS: Record<string, LucideIcon> = {
  COMMON: LayoutGrid,
  ROOM: BedDouble,
  BATHROOM: ShowerHead,
  LAUNDRY: WashingMachine,
  SAFETY: ShieldCheck,
  PARKING: Car,
  KITCHEN: CookingPot,
};
const SERVICE_TIMING_OPTIONS = [
  ['PROPERTY_ENTRY', 'Property entry'],
  ['MAIN_GATE', 'Main gate'],
  ['LATE_NIGHT_ENTRY', 'Late-night entry'],
  ['VISITOR', 'Visitor timings'],
  ['HOT_WATER', 'Hot water'],
  ['WASHING_MACHINE', 'Washing machine'],
  ['LAUNDRY_COLLECTION', 'Laundry collection'],
  ['LAUNDRY_DELIVERY', 'Laundry delivery'],
  ['SELF_COOKING_KITCHEN', 'Self-cooking kitchen'],
  ['HOUSEKEEPING', 'Housekeeping'],
  ['GYM', 'Gym'],
  ['COMMON_TELEVISION', 'Common television'],
  ['TERRACE_ACCESS', 'Terrace access'],
  ['QUIET_HOURS', 'Quiet hours'],
  ['MANAGER_AVAILABILITY', 'Manager availability'],
  ['EMERGENCY_ASSISTANCE', 'Emergency assistance'],
] as const;

interface WizardResumeMetadata {
  version: 1 | 2 | 3;
  propertyId: string | null;
  draftRequestId: string;
  step: number;
  savedAt: number;
  initialForm?: InitialRegistrationForm;
  localPhotoCount?: number;
  declarationAccepted?: boolean;
  serverDraftStarted?: boolean;
}

interface WizardPhoto {
  photo: PropertyPhoto;
  state: PhotoState;
  file?: File;
  localUrl?: string;
  replacementOf?: string;
  progress: number;
  error?: string;
  retryable?: boolean;
}

function getPhotoStateSignature(photos: WizardPhoto[]): string {
  return JSON.stringify(photos.filter((item) => item.state === 'VERIFIED').map((item) => ({
    id: item.photo.id,
    sortOrder: item.photo.sortOrder,
    isCover: item.photo.isCover,
  })));
}

interface PropertyFormState {
  propertyName: string;
  category: PropertyDraftData['property_category'];
  accommodationType: PropertyDraftData['accommodation_type'];
  establishedYear: number | null;
  managedBy: PropertyDraftData['managed_by'];
  contactName: string;
  primaryMobile: string;
  alternateMobile: string;
  whatsappContact: string;
  preferredContactHours: string;
  propertyVisitingHours: string;
  description: string;
  state: string;
  city: string;
  locality: string;
  address: string;
  buildingDoorNumber: string;
  pinCode: string;
  landmark: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  source: 'GPS' | 'MANUAL' | null;
  capturedAt: string | null;
  roadAccessType: 'MAIN_ROAD' | 'INTERIOR_ROAD' | null;
  amenityCodes: string[];
  amenitySettings: PropertyAmenitySettings;
  nearbyFacilities: PropertyNearbyFacility[];
  food: PropertyDraftData['food'];
  foodMenu: PropertyFoodMenuEntry[];
  rules: PropertyRules;
  serviceTimings: PropertyServiceTiming[];
}

type InitialRegistrationForm = Pick<PropertyFormState,
  | 'propertyName'
  | 'category'
  | 'contactName'
  | 'primaryMobile'
  | 'state'
  | 'city'
  | 'locality'
  | 'address'
  | 'pinCode'
  | 'latitude'
  | 'longitude'
  | 'accuracy'
  | 'source'
  | 'capturedAt'
>;

function isInitialRegistrationForm(value: unknown): value is InitialRegistrationForm {
  if (!value || typeof value !== 'object') return false;
  const form = value as Record<string, unknown>;
  return typeof form.propertyName === 'string'
    && ["Men's PG", "Women's PG", 'Co-living'].includes(String(form.category))
    && typeof form.contactName === 'string'
    && typeof form.primaryMobile === 'string'
    && typeof form.state === 'string'
    && typeof form.city === 'string'
    && typeof form.locality === 'string'
    && typeof form.address === 'string'
    && typeof form.pinCode === 'string'
    && (form.latitude === null || (typeof form.latitude === 'number' && Number.isFinite(form.latitude)))
    && (form.longitude === null || (typeof form.longitude === 'number' && Number.isFinite(form.longitude)))
    && (form.accuracy === null || (typeof form.accuracy === 'number' && Number.isFinite(form.accuracy)))
    && (form.source === null || form.source === 'GPS' || form.source === 'MANUAL')
    && (form.capturedAt === null || typeof form.capturedAt === 'string');
}

function getInitialRegistrationForm(form: PropertyFormState): InitialRegistrationForm {
  return {
    propertyName: form.propertyName,
    category: form.category,
    contactName: form.contactName,
    primaryMobile: form.primaryMobile,
    state: form.state,
    city: form.city,
    locality: form.locality,
    address: form.address,
    pinCode: form.pinCode,
    latitude: form.latitude,
    longitude: form.longitude,
    accuracy: form.accuracy,
    source: form.source,
    capturedAt: form.capturedAt,
  };
}

const EMPTY_FORM = (): PropertyFormState => ({
  propertyName: '',
  category: "Men's PG",
  accommodationType: 'PG',
  establishedYear: null,
  managedBy: 'OWNER',
  contactName: '',
  primaryMobile: '',
  alternateMobile: '',
  whatsappContact: '',
  preferredContactHours: '',
  propertyVisitingHours: '',
  description: '',
  state: '',
  city: '',
  locality: '',
  address: '',
  buildingDoorNumber: '',
  pinCode: '',
  landmark: '',
  latitude: null,
  longitude: null,
  accuracy: null,
  source: null,
  capturedAt: null,
  roadAccessType: null,
  amenityCodes: [],
  amenitySettings: {},
  nearbyFacilities: [],
  food: {
    food_available: false,
    vegetarian_available: false,
    non_vegetarian_available: false,
    eggs_available: false,
    jain_available: false,
    breakfast_available: false,
    lunch_available: false,
    evening_snacks_available: false,
    dinner_available: false,
    food_carriage_available: false,
    self_cooking_available: false,
    food_charge_mode: 'NOT_APPLICABLE',
    food_type: 'VEGETARIAN',
    preparation_type: 'IN_HOUSE',
    serving_method: 'BUFFET',
    additional_servings: 'UNAVAILABLE',
    packed_breakfast: false,
    packed_lunch: false,
    special_dietary_requests: false,
    sunday_food_available: false,
    public_holiday_food_available: false,
    menu_configuration_mode: 'NOT_CONFIGURED',
    meal_timing_mode: 'SAME_DAILY',
    default_meal_timings: {},
  },
  foodMenu: [],
  rules: {
    fullDayAccess: false,
    entryTime: '07:00',
    exitTime: '22:00',
    visitorPolicy: 'NOT_ALLOWED',
    overnightGuestPolicy: 'NOT_ALLOWED',
    outsideFoodPolicy: 'ALLOWED',
    inRoomCookingAllowed: false,
    smokingAllowed: false,
    alcoholAllowed: false,
    petsAllowed: false,
    quietHoursStart: null,
    quietHoursEnd: null,
    noticePeriodDays: 30,
    customRules: [],
  },
  serviceTimings: [],
});

function normalizeMobile(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return value.trim();
}

function mapRecordToForm(property: PropertyRecord): PropertyFormState {
  const location = property.location;
  return {
    propertyName: property.propertyName ?? '',
    category: property.propertyCategory ?? "Men's PG",
    accommodationType: property.accommodationType ?? 'PG',
    establishedYear: property.establishedYear ?? null,
    managedBy: property.managedBy ?? 'OWNER',
    contactName: property.contactPersonName ?? '',
    primaryMobile: property.primaryMobile ?? '',
    alternateMobile: property.alternateMobile ?? '',
    whatsappContact: property.whatsappContact ?? '',
    preferredContactHours: property.preferredContactHours ?? '',
    propertyVisitingHours: property.propertyVisitingHours ?? '',
    description: property.description ?? '',
    state: location?.state ?? '',
    city: location?.city ?? '',
    locality: location?.locality ?? '',
    address: location?.completeAddress ?? '',
    buildingDoorNumber: location?.buildingDoorNumber ?? '',
    pinCode: location?.pinCode ?? '',
    landmark: location?.landmark ?? '',
    latitude: location?.latitude ?? null,
    longitude: location?.longitude ?? null,
    accuracy: location?.gpsAccuracyMeters ?? null,
    source: location?.locationSource ?? null,
    capturedAt: location?.locationCapturedAt ?? null,
    roadAccessType: location?.roadAccessType ?? null,
    amenityCodes: property.amenities.map((amenity) => amenity.code),
    amenitySettings: property.amenitySettings ?? {},
    nearbyFacilities: property.nearbyFacilities ?? [],
    food: {
      food_available: property.food?.foodAvailable ?? false,
      vegetarian_available: property.food?.vegetarianAvailable ?? false,
      non_vegetarian_available: property.food?.nonVegetarianAvailable ?? false,
      eggs_available: property.food?.eggsAvailable ?? false,
      jain_available: property.food?.jainAvailable ?? false,
      breakfast_available: property.food?.breakfastAvailable ?? false,
      lunch_available: property.food?.lunchAvailable ?? false,
      evening_snacks_available: property.food?.eveningSnacksAvailable ?? false,
      dinner_available: property.food?.dinnerAvailable ?? false,
      food_carriage_available: property.food?.foodCarriageAvailable ?? false,
      self_cooking_available: property.food?.selfCookingAvailable ?? false,
      food_charge_mode: property.food?.foodChargeMode ?? 'NOT_APPLICABLE',
      food_type: property.food?.foodType ?? 'VEGETARIAN',
      preparation_type: property.food?.preparationType ?? 'IN_HOUSE',
      serving_method: property.food?.servingMethod ?? 'BUFFET',
      additional_servings: property.food?.additionalServings ?? 'UNAVAILABLE',
      packed_breakfast: property.food?.packedBreakfast ?? false,
      packed_lunch: property.food?.packedLunch ?? false,
      special_dietary_requests: property.food?.specialDietaryRequests ?? false,
      sunday_food_available: property.food?.sundayFoodAvailable ?? false,
      public_holiday_food_available: property.food?.publicHolidayFoodAvailable ?? false,
      menu_configuration_mode: property.food?.menuConfigurationMode ?? 'NOT_CONFIGURED',
      meal_timing_mode: property.food?.mealTimingMode ?? 'SAME_DAILY',
      default_meal_timings: property.food?.defaultMealTimings ?? {},
    },
    foodMenu: property.foodMenu ?? [],
    rules: property.rules ?? EMPTY_FORM().rules,
    serviceTimings: property.serviceTimings ?? [],
  };
}

async function mapRecordToPhotos(property: PropertyRecord): Promise<WizardPhoto[]> {
  const urls = await getPrivatePhotoUrls(property.photos.filter((photo) => photo.uploadStatus === 'VERIFIED' && !photo.mediaUrl).map((photo) => photo.id));
  return Promise.all(property.photos.map(async (photo) => {
    if (photo.uploadStatus !== 'VERIFIED') {
      return {
        photo,
        state: 'FAILED' as const,
        progress: 0,
        error: 'This upload did not finish. Remove it and select the image again.',
      };
    }
    try {
      const url = photo.mediaUrl || urls[photo.id]?.url;
      if (!url) throw new Error('Preview unavailable');
      return { photo, state: 'VERIFIED' as const, progress: 100, localUrl: url };
    } catch {
      return { photo, state: 'VERIFIED' as const, progress: 100, error: 'Preview unavailable. The verified image remains saved.' };
    }
  }));
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      await task(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

type FoodEditorTab = 'settings' | 'timings' | 'menu' | 'facilities';

function FoodOptionGroup({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="owner-food-choice-group">
      {options.map((option) => (
        <label key={option.value} className="owner-food-choice">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          {value === option.value && <Check size={14} className="food-reference-choice-check" aria-hidden="true" />}<span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

function RulesToggleRow({
  icon: Icon,
  label,
  enabled,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <div className="op-rules-toggle-row">
      <Icon className="op-rules-toggle-icon" size={18} aria-hidden="true" />
      <span className="op-rules-toggle-label"><HomeText>{label}</HomeText></span>
      <button type="button" role="switch" aria-checked={enabled} aria-label={label}
        className={`op-rules-toggle ${enabled ? 'is-on' : ''}`} onClick={() => onChange(!enabled)}>
        <span />
      </button>
    </div>
  );
}

function RulesChargeField({
  icon: Icon,
  label,
  value,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  value: 'INCLUDED' | 'SEPARATE' | null;
  onChange: (value: 'INCLUDED' | 'SEPARATE' | null) => void;
}) {
  return (
    <article className="op-rules-charge-card">
      <h4><Icon size={17} aria-hidden="true" /><HomeText>{label}</HomeText></h4>
      <div className="op-rules-charge-options" role="group" aria-label={`${label} selection`}>
        {CHARGE_MODE_OPTIONS.map((option) => (
          <button type="button" key={option.label} aria-pressed={value === option.value}
            className={value === option.value ? 'is-selected' : ''}
            onClick={() => onChange(option.value)}>
            <HomeText>{option.label}</HomeText>
          </button>
        ))}
      </div>
    </article>
  );
}

export const OwnerPropertiesPage: React.FC<{
  modulePropertyId?: string;
  moduleSectionOverride?: string;
  initialFoodTab?: FoodEditorTab;
  initialMenuDay?: number;
  initialClearFood?: boolean;
  onFoodTabChange?: (tab: FoodEditorTab) => void;
  onModuleClose?: () => void;
}> = ({ modulePropertyId, moduleSectionOverride, initialFoodTab = 'settings', initialMenuDay = 1, initialClearFood = false, onFoodTabChange, onModuleClose }) => {
  const [enteredAt] = useState(() => performance.now());
  const [stepDirection, setStepDirection] = useState(1);
  const [qrTarget, setQrTarget] = useState<PropertyRecord | null>(null);
  const auth = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const navigate = useNavigate();
  const ownerViewKey = auth.user?.id || '';
  const [returnView] = useState(() => propertyListingViews.get(ownerViewKey));
  const restoredListScroll = useRef(false);
  const [savedRegistrationAvailable, setSavedRegistrationAvailable] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const route = useParams<{ propertyId: string; section: string }>();
  const editingPropertyId = modulePropertyId ?? route.propertyId ?? searchParams.get('edit');
  const moduleSection = moduleSectionOverride ?? route.section ?? searchParams.get('section') ?? '';
  const isFoodModulePage = moduleSection === 'food' && Boolean(modulePropertyId);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [menuDay, setMenuDay] = useState(initialMenuDay);
  const selectedFoodTabRef = useRef<HTMLButtonElement>(null);
  const selectedMenuDayRef = useRef<HTMLButtonElement>(null);
  const configurationSnapshot = useRef({ food: true, rules: true });
  const [records, setRecords] = useState<PropertyRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [page, setPage] = useState(returnView?.page ?? 0);
  const [search, setSearch] = useState(returnView?.search ?? '');
  const [statusFilter, setStatusFilter] = useState<PropertyStatusFilterKey>(returnView?.status ?? 'ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const wizardRequested = searchParams.get('wizard') === '1';
  const [wizardOpen, setWizardOpen] = useState(wizardRequested);
  const [step, setStep] = useState(1);
  const [editingExisting, setEditingExisting] = useState(false);
  const [focusedSection, setFocusedSection] = useState('');
  const [facilityEditorTab, setFacilityEditorTab] = useState<'facilities' | 'timings'>('facilities');
  const [facilityCategoryOverrides, setFacilityCategoryOverrides] = useState<Record<string, boolean>>({});
  const [rulesAccessExpanded, setRulesAccessExpanded] = useState(true);
  const [rulesPoliciesExpanded, setRulesPoliciesExpanded] = useState(false);
  const [customRuleKeys, setCustomRuleKeys] = useState<string[]>([]);
  const [foodEditorTab, setFoodEditorTab] = useState<FoodEditorTab>(initialFoodTab);
  const [confirmClearFood, setConfirmClearFood] = useState(false);
  const [originalApprovalStatus, setOriginalApprovalStatus] = useState<PropertyRecord['approvalStatus'] | null>(null);
  const isApprovedProperty = originalApprovalStatus === 'APPROVED';
  const [foodSettingsConfigured, setFoodSettingsConfigured] = useState(true);
  const [rulesSettingsConfigured, setRulesSettingsConfigured] = useState(true);
  const [sameWhatsappAsMobile, setSameWhatsappAsMobile] = useState(false);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [draftRevisionId, setDraftRevisionId] = useState<string | null>(null);
  const [draftRevisionUpdatedAt, setDraftRevisionUpdatedAt] = useState<string | null>(null);
  const [moduleRevisionId, setModuleRevisionId] = useState<string | null>(null);
  const [moduleRevisionUpdatedAt, setModuleRevisionUpdatedAt] = useState<string | null>(null);
  const [serverDraftStarted, setServerDraftStarted] = useState(false);
  const [draftRequestId, setDraftRequestId] = useState<string>(() => crypto.randomUUID());
  const [form, setForm] = useState<PropertyFormState>(() => ({
    ...EMPTY_FORM(),
    contactName: auth.profile?.full_name ?? '',
    primaryMobile: auth.profile?.mobile_number ?? '',
  }));
  const [photos, setPhotos] = useState<WizardPhoto[]>([]);
  const [reservationNow, setReservationNow] = useState(() => Date.now());
  const [amenities, setAmenities] = useState<PropertyAmenityOption[]>([]);
  const [amenitiesLoading, setAmenitiesLoading] = useState(true);
  const [nearbyFacilityOptions, setNearbyFacilityOptions] = useState<PropertyNearbyFacilityOption[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [submissionProgress, setSubmissionProgress] = useState<{ percent: number; stage: string } | null>(null);
  const [restoringWizard, setRestoringWizard] = useState(false);
  const [isDraggingPhotos, setIsDraggingPhotos] = useState(false);
  const [geolocationAttempted, setGeolocationAttempted] = useState(false);
  const [gpsMessage, setGpsMessage] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(false);

  useEffect(() => {
    setFoodEditorTab(initialFoodTab);
  }, [initialFoodTab]);
  useEffect(() => {
    selectedFoodTabRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [foodEditorTab]);
  useEffect(() => {
    selectedMenuDayRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [menuDay]);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const [propertyCompressorOpen, setPropertyCompressorOpen] = useState(false);
  const [propertyCompressorMode, setPropertyCompressorMode] = useState<'camera' | 'upload'>('upload');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraCaptures, setCameraCaptures] = useState<Array<{ file: File; url: string }>>([]);
  const [deleteTarget, setDeleteTarget] = useState<PropertyRecord | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);
  const [overflowFiles, setOverflowFiles] = useState<File[]>([]);
  const [overflowSelection, setOverflowSelection] = useState<number[]>([]);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraCapturesRef = useRef<Array<{ file: File; url: string }>>([]);
  const photosRef = useRef<WizardPhoto[]>([]);
  const uploadLock = useRef(false);
  const listRequest = useRef(0);
  const draftSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const initialDraftSnapshot = useRef<string | null>(null);
  const initialPhotoSignature = useRef<string | null>(null);
  const restoredUserId = useRef<string | null>(null);
  const restoringWizardRef = useRef(false);

  const verifiedPhotos = useMemo(
    () => photos.filter((item) => item.state === 'VERIFIED'),
    [photos],
  );
  const verifiedCount = verifiedPhotos.length;
  const submissionPhotoCount = propertyId
    ? verifiedCount
    : photos.filter((item) => Boolean(item.file)).length;
  const reviewPhotos = propertyId ? verifiedPhotos : photos.filter((item) => Boolean(item.localUrl));
  const replacementTargets = new Set(photos.map((item) => item.replacementOf).filter((id): id is string => Boolean(id)));
  const photoCapacityUsed = photos.filter((item) => {
    if (replacementTargets.has(item.photo.id)) return false;
    if (item.state !== 'FAILED') return true;
    if (!['PENDING', 'DELETE_PENDING'].includes(item.photo.uploadStatus)) return false;
    if (!item.photo.uploadExpiresAt) return true;
    const expiresAt = Date.parse(item.photo.uploadExpiresAt);
    return !Number.isFinite(expiresAt) || expiresAt > reservationNow;
  }).length;
  const activeUploads = photos.filter((item) => (
    ['PROCESSING', 'UPLOADING', 'CONFIRMING'].includes(item.state)
    || (item.state === 'QUEUED' && (propertyId !== null || serverDraftStarted))
  ));
  const aggregateUploadProgress = activeUploads.length
    ? Math.round(activeUploads.reduce((total, item) => total + item.progress, 0) / activeUploads.length)
    : 0;
  const failedRetryableCount = photos.filter((item) => item.state === 'FAILED' && item.file && item.retryable !== false).length;
  const pageCount = Math.max(1, Math.ceil(totalCount / PROPERTY_PAGE_SIZE));
  const visibleRecords = records;

  const refreshList = useCallback(async () => {
    const requestId = ++listRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const result = await listOwnerPropertySummaries({
        limit: PROPERTY_PAGE_SIZE,
        offset: page * PROPERTY_PAGE_SIZE,
        search,
        status: statusFilter,
      });
      if (requestId !== listRequest.current) return;
      setRecords(result.items);
      setTotalCount(result.totalCount);
      setStatusCounts(result.statusCounts ?? {});
    } catch (reason) {
      if (requestId === listRequest.current) setLoadError(reason instanceof Error ? reason.message : 'Properties could not be loaded.');
    } finally {
      if (requestId === listRequest.current) setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    if (editingPropertyId) return;
    void refreshList();
    return () => { listRequest.current += 1; };
  }, [refreshList, refreshVersion, editingPropertyId]);

  const previousListFilter = useRef({ search, statusFilter });
  useEffect(() => {
    if (previousListFilter.current.search !== search || previousListFilter.current.statusFilter !== statusFilter) setPage(0);
    previousListFilter.current = { search, statusFilter };
  }, [search, statusFilter]);

  const rememberListing = () => {
    if (!ownerViewKey) return;
    propertyListingViews.set(ownerViewKey, { search, status: statusFilter, page, scrollTop: document.querySelector('.owner-main-scroll')?.scrollTop ?? 0 });
  };

  useEffect(() => {
    if (loading || loadError || wizardOpen || editingPropertyId || restoredListScroll.current) return;
    const frame = requestAnimationFrame(() => {
      const scroll = document.querySelector('.owner-main-scroll');
      if (scroll) scroll.scrollTop = propertyListingViews.get(ownerViewKey)?.scrollTop ?? returnView?.scrollTop ?? 0;
      restoredListScroll.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, loadError, wizardOpen, editingPropertyId, returnView, ownerViewKey]);

  // The bare listing URL always renders the list, including browser/hardware Back from Add PG.
  useEffect(() => {
    if (!editingPropertyId) setWizardOpen(wizardRequested);
    if (wizardRequested) restoredListScroll.current = false;
    else setRestoringWizard(false);
  }, [wizardRequested, editingPropertyId]);

  useEffect(() => {
    if (!wizardRequested || !auth.user?.id) return;
    let active = true;
    void getOwnerIdentity().then((identity) => {
      if (!active || identity.effectiveApprovedVerification?.status === 'APPROVED') return;
      setWizardOpen(false);
      setError('Complete owner identity verification before adding a property.');
      navigate('/owner/profile');
    }).catch(() => {
      if (active) {
        setWizardOpen(false);
        navigate('/owner/profile');
      }
    });
    return () => { active = false; };
  }, [auth.user?.id, navigate, wizardRequested]);

  useEffect(() => {
    if (!ownerViewKey || wizardRequested || editingPropertyId) return;
    try { setSavedRegistrationAvailable(Boolean(localStorage.getItem(`${WIZARD_STORAGE_PREFIX}${ownerViewKey}`))); }
    catch { setSavedRegistrationAvailable(false); }
  }, [ownerViewKey, wizardRequested, editingPropertyId]);

  useEffect(() => {
    const deleteId = searchParams.get('delete');
    if (!deleteId || loading) return;
    const target = records.find((property) => property.id === deleteId);
    if (target) setDeleteTarget(target);
    else if (!loadError) setLoadError('That property could not be loaded for archiving.');
  }, [loadError, loading, records, searchParams]);

  useEffect(() => {
    let active = true;
    const pageIds = visibleRecords.map((property) => property.id);
    const coverIds = visibleRecords.map((property, index) => {
      const cover = property.photos.find((photo) => photo.isCover) ?? property.photos[0];
      return cover && !cover.mediaUrl && cover.uploadStatus === 'VERIFIED' ? cover.id : null;
    }).filter((id): id is string => Boolean(id));
    if (!coverIds.length) return;
    void getPrivatePhotoUrls(coverIds).then((resolvedUrls) => {
      if (!active) return;
      setRecords((current) => current.map((property) => pageIds.includes(property.id)
        ? {
          ...property,
          photos: property.photos.map((photo) => photo.mediaUrl || !resolvedUrls[photo.id]?.url
            ? photo
            : { ...photo, mediaUrl: resolvedUrls[photo.id].url }),
        }
        : property));
    }).catch((reason: unknown) => {
      if (active) setLoadError(reason instanceof Error ? reason.message : 'Property photographs could not be loaded.');
    });
    return () => { active = false; };
  }, [visibleRecords]);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    if (!photos.some((item) => item.photo.uploadExpiresAt
      && Date.parse(item.photo.uploadExpiresAt) > reservationNow)) return;
    const timer = window.setInterval(() => setReservationNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [photos, reservationNow]);

  useEffect(() => {
    cameraCapturesRef.current = cameraCaptures;
  }, [cameraCaptures]);

  useEffect(() => {
    if (!cameraOpen) return;
    let active = true;
    setCameraLoading(true);
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraLoading(false);
      setCameraError('Live camera capture is not supported in this browser. Use the device camera picker instead.');
      return () => { active = false; };
    }
    void navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    }).then((stream) => {
      if (!active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStreamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraLoading(false);
    }).catch(() => {
      if (active) {
        setCameraLoading(false);
        setCameraError('Camera access is unavailable. Allow camera access or use the device camera picker instead.');
      }
    });
    return () => {
      active = false;
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    };
  }, [cameraOpen]);

  useEffect(() => () => {
    photosRef.current.forEach((item) => {
      if (item.localUrl) URL.revokeObjectURL(item.localUrl);
    });
    cameraCapturesRef.current.forEach((capture) => URL.revokeObjectURL(capture.url));
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    void Promise.all([listAmenities(), listNearbyFacilities()])
      .then(([amenityOptions, nearbyOptions]) => {
        setAmenities(amenityOptions);
        setNearbyFacilityOptions(nearbyOptions);
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : 'Property facilities could not be loaded.');
      })
      .finally(() => setAmenitiesLoading(false));
  }, []);

  useEffect(() => {
    const editId = editingPropertyId;
    if (!editId || wizardOpen) return;
    let active = true;
    const section = moduleSection;
    const moduleName: OwnerPropertyModuleName = section === 'food'
      ? 'FOOD'
      : section === 'rules'
        ? 'RULES'
        : section === 'facilities'
          ? 'FACILITIES'
          : 'PROPERTY_SETTINGS';
    void (async () => {
      const summaryResult = await listOwnerPropertySummaries({
        limit: 1,
        offset: 0,
        propertyId: editId,
      });
      const summary = summaryResult.items[0];
      if (!active || !summary) {
        if (active) setLoadError('That property could not be loaded for editing.');
        return;
      }
      if (route.propertyId && summary.approvalStatus !== 'APPROVED') { setLoadError('Approved property modules are unavailable for this property. Use its draft editor when eligible.'); return; }
      if (!['DRAFT', 'CORRECTIONS_REQUIRED', 'APPROVED'].includes(summary.approvalStatus)) {
        setLoadError('This property is locked while it is under review.');
        return;
      }
      const moduleResult = summary.approvalStatus === 'APPROVED'
        ? await getOwnerPropertyModule(editId, moduleName)
        : null;
      const property = moduleResult?.property
        ?? (await listOwnerProperties(1, 0, editId)).items[0];
      if (!active || !property) {
        if (active) setLoadError('That property could not be loaded for editing.');
        return;
      }
      const nextPhotos = await mapRecordToPhotos(property);
      const revisionStatus = await getOwnerPropertyRevisionStatus(property.id);
      if (!active) return;
      if (revisionStatus?.pendingRevisionId) {
        setLoadError('An update revision is already pending approval. The published property remains visible until review completes.');
        return;
      }
      setPropertyId(property.id);
      setDraftRevisionId(revisionStatus?.draftRevisionId ?? null);
      setDraftRevisionUpdatedAt(
        revisionStatus?.draftRevisionId === property.revisionId
          ? property.revisionUpdatedAt ?? null
          : null,
      );
      setModuleRevisionId(property.revisionId ?? null);
      setModuleRevisionUpdatedAt(property.revisionUpdatedAt ?? null);
      setDraftRequestId(crypto.randomUUID());
      const nextForm = mapRecordToForm(property);
      initialDraftSnapshot.current = JSON.stringify(nextForm);
      initialPhotoSignature.current = getPhotoStateSignature(nextPhotos);
      setOriginalApprovalStatus(property.approvalStatus);
      configurationSnapshot.current = { food: property.food !== null, rules: property.rules !== null };
      setFoodSettingsConfigured(property.food !== null);
      setRulesSettingsConfigured(property.rules !== null);
      setForm(nextForm);
      setPhotos(nextPhotos);
      setEditingExisting(true);
      setFocusedSection(section);
      if (section === 'food' && initialClearFood) setFoodSettingsConfigured(false);
      const sectionSteps: Record<string, number> = {
        basic: 1,
        location: 2,
        photos: 3,
        facilities: 4,
        food: 5,
        rules: 5,
        advanced: 1,
      };
      setStep(sectionSteps[section] ?? 1);
      setGeolocationAttempted(false);
      setWizardOpen(true);
      if (!modulePropertyId && !route.propertyId) setSearchParams({ edit: editId, section, wizard: '1' });
    })().catch((reason: unknown) => {
      if (active) setLoadError(reason instanceof Error ? reason.message : 'Property could not be loaded.');
    });
    return () => { active = false; };
  }, [editingPropertyId, initialClearFood, modulePropertyId, moduleSection, route.propertyId, setSearchParams, wizardOpen]);

  useEffect(() => {
    const userId = auth.user?.id;
    if (!wizardRequested || !userId || restoredUserId.current === userId || editingPropertyId || editingExisting) return;
    restoredUserId.current = userId;

    const storageKey = `${WIZARD_STORAGE_PREFIX}${userId}`;
    let raw: string | null;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      return;
    }
    if (!raw) return;

    let metadata: WizardResumeMetadata;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid wizard metadata');
      const candidate = parsed as Partial<WizardResumeMetadata>;
      if (![1, 2, 3].includes(candidate.version ?? 0)
        || typeof candidate.draftRequestId !== 'string'
        || !/^[0-9a-f-]{36}$/i.test(candidate.draftRequestId)
        || !Number.isInteger(candidate.step)
        || (candidate.step ?? 0) < 1
        || (candidate.step ?? 0) > (candidate.version === 1 ? 4 : 6)
        || (candidate.propertyId !== null
          && (typeof candidate.propertyId !== 'string' || !/^[0-9a-f-]{36}$/i.test(candidate.propertyId)))
        || (candidate.version === 3 && (
          !isInitialRegistrationForm(candidate.initialForm)
          || !Number.isInteger(candidate.localPhotoCount)
          || (candidate.localPhotoCount ?? -1) < 0
          || (candidate.localPhotoCount ?? 8) > 7
          || typeof candidate.declarationAccepted !== 'boolean'
          || typeof candidate.serverDraftStarted !== 'boolean'
        ))) {
        throw new Error('Invalid wizard metadata');
      }
      metadata = candidate as WizardResumeMetadata;
    } catch {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        setError('Invalid saved form data could not be cleared from this device.');
      }
      return;
    }

    let active = true;
    restoringWizardRef.current = true;
    setRestoringWizard(true);
    void (async () => {
      try {
        const restoreLocalRegistration = () => {
          if (!active || metadata.version !== 3 || !metadata.initialForm) return false;
          setPropertyId(metadata.propertyId);
          setDraftRevisionId(null);
          setDraftRevisionUpdatedAt(null);
          setModuleRevisionId(null);
          setModuleRevisionUpdatedAt(null);
          setDraftRequestId(metadata.draftRequestId);
          setServerDraftStarted(metadata.serverDraftStarted ?? false);
          setOriginalApprovalStatus(null);
          setEditingExisting(false);
          setFocusedSection('');
          setForm({ ...EMPTY_FORM(), ...metadata.initialForm });
          setPhotos([]);
          setStep(Math.min(metadata.step, 3));
          setDeclarationAccepted(metadata.declarationAccepted ?? false);
          setGeolocationAttempted(false);
          setWizardOpen(true);
          setSearchParams({ wizard: '1' });
          setNotice(metadata.localPhotoCount
            ? `Your details were restored. Re-select your ${metadata.localPhotoCount} photo${metadata.localPhotoCount === 1 ? '' : 's'}; photo files are not stored in the browser.`
            : 'Your saved property details were restored.');
          return true;
        };
        let resumedPropertyId = metadata.propertyId;
        if (!resumedPropertyId && metadata.version === 3 && !metadata.serverDraftStarted) {
          if (restoreLocalRegistration()) return;
        }
        if (!resumedPropertyId && (metadata.version !== 3 || metadata.serverDraftStarted)) {
          resumedPropertyId = await findOwnerDraftByRequest(metadata.draftRequestId);
          if (!active) return;
        }
        if (!resumedPropertyId) {
          if (restoreLocalRegistration()) {
            setNotice(metadata.localPhotoCount
              ? `Your details were restored. Re-select your ${metadata.localPhotoCount} photo${metadata.localPhotoCount === 1 ? '' : 's'}; no server draft was found.`
              : 'Your saved property details were restored; no server draft was found.');
            return;
          }
          localStorage.removeItem(storageKey);
          setNotice('No server-saved property draft was found. Start a new draft to continue.');
          setWizardOpen(false);
          setSearchParams({});
          return;
        }
        const result = await listOwnerProperties(1, 0, resumedPropertyId);
        const property = result.items[0];
        if (!active) return;
        if (!property || !['DRAFT', 'CORRECTIONS_REQUIRED'].includes(property.approvalStatus)) {
          localStorage.removeItem(storageKey);
          setNotice('The saved property draft is no longer editable.');
          setWizardOpen(false);
          setSearchParams({});
          return;
        }
        const restoredPhotos = await mapRecordToPhotos(property);
        if (!active) return;
        setPropertyId(property.id);
        setDraftRevisionId(null);
        setDraftRevisionUpdatedAt(null);
        setModuleRevisionId(null);
        setModuleRevisionUpdatedAt(null);
        setDraftRequestId(metadata.draftRequestId);
        setServerDraftStarted(metadata.version === 3 && metadata.serverDraftStarted === true);
        initialDraftSnapshot.current = null;
        initialPhotoSignature.current = null;
        setOriginalApprovalStatus(null);
        setEditingExisting(false);
        setFocusedSection('');
        setForm(mapRecordToForm(property));
        setPhotos(restoredPhotos);
        setStep(metadata.step);
        setGeolocationAttempted(false);
        setWizardOpen(true);
        setSearchParams({ wizard: '1' });
        setNotice('Your saved property wizard has been restored.');
      } catch (reason) {
        if (active) {
          setNotice(reason instanceof Error
            ? `The saved property wizard could not be restored: ${reason.message}`
            : 'The saved property wizard could not be restored.');
          setWizardOpen(false);
          setSearchParams({});
        }
      } finally {
        if (active) {
          restoringWizardRef.current = false;
          setRestoringWizard(false);
        }
      }
    })();
    return () => {
      active = false;
      restoringWizardRef.current = false;
    };
  }, [auth.user?.id, editingPropertyId, editingExisting, setSearchParams, wizardRequested]);

  useEffect(() => {
    const userId = auth.user?.id;
    if (!wizardOpen || !userId || restoringWizardRef.current || editingExisting || editingPropertyId) return;
    try {
      const metadata: WizardResumeMetadata = {
        version: editingExisting ? 2 : 3,
        propertyId,
        draftRequestId,
        step,
        savedAt: Date.now(),
        ...(!editingExisting ? {
          initialForm: getInitialRegistrationForm(form),
          localPhotoCount: photos.filter((item) => item.file).length,
          declarationAccepted,
          serverDraftStarted,
        } : {}),
      };
      localStorage.setItem(`${WIZARD_STORAGE_PREFIX}${userId}`, JSON.stringify(metadata));
    } catch {
      setError('Your in-progress property form could not be saved on this device. Keep this page open.');
    }
  }, [auth.user?.id, declarationAccepted, draftRequestId, editingExisting, editingPropertyId, form, photos, propertyId, restoringWizard, serverDraftStarted, step, wizardOpen]);

  const updateForm = <K extends keyof PropertyFormState>(key: K, value: PropertyFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === 'food' || key === 'foodMenu') setFoodSettingsConfigured(true);
    if (key === 'rules') setRulesSettingsConfigured(true);
  };

  const updateRuleToggle = (key: PropertyBooleanRuleKey, enabled: boolean) => {
    updateForm('rules', { ...form.rules, [key]: enabled });
  };

  const addCustomRule = () => {
    setCustomRuleKeys((current) => [...current, crypto.randomUUID()]);
    updateForm('rules', { ...form.rules, customRules: [...form.rules.customRules, { title: '', description: '' }] });
  };

  const moveCustomRule = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= form.rules.customRules.length) return;
    const customRules = [...form.rules.customRules];
    [customRules[index], customRules[targetIndex]] = [customRules[targetIndex], customRules[index]];
    updateForm('rules', { ...form.rules, customRules });
    setCustomRuleKeys((current) => {
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };

  const removeCustomRule = (index: number) => {
    updateForm('rules', { ...form.rules, customRules: form.rules.customRules.filter((_, itemIndex) => itemIndex !== index) });
    setCustomRuleKeys((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const updateServiceTiming = (serviceCode: string, patch: Partial<PropertyServiceTiming>) => {
    setForm((current) => {
      const existing = current.serviceTimings.find((timing) => timing.serviceCode === serviceCode);
      const next = existing
        ? { ...existing, ...patch }
        : {
          serviceCode,
          timingMode: 'NOT_APPLICABLE' as const,
          startTime: null,
          endTime: null,
          schedule: {},
          ...patch,
        };
      return {
        ...current,
        serviceTimings: current.serviceTimings.some((timing) => timing.serviceCode === serviceCode)
          ? current.serviceTimings.map((timing) => timing.serviceCode === serviceCode ? next : timing)
          : [...current.serviceTimings, next],
      };
    });
  };

  const captureCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGpsMessage('Location is unavailable in this browser. You can enter the address and place a pin manually.');
      return;
    }
    setGpsMessage('Requesting permission to capture the property location…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((current) => ({
          ...current,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          source: 'GPS',
          capturedAt: new Date(position.timestamp).toISOString(),
        }));
        setGpsMessage(`GPS location captured (±${Math.round(position.coords.accuracy)} m). Check the pin on the map.`);
      },
      (positionError) => {
        const message = positionError.code === positionError.PERMISSION_DENIED
          ? 'Location permission was denied. Enter the address and choose a map pin manually.'
          : positionError.code === positionError.TIMEOUT
            ? 'Location request timed out. Retry, or choose a map pin manually.'
            : 'Current location is unavailable. Enter the address and choose a map pin manually.';
        setGpsMessage(message);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  };

  const selectManualPoint = (latitude: number, longitude: number) => {
    setForm((current) => ({
      ...current,
      latitude,
      longitude,
      accuracy: null,
      source: 'MANUAL',
      capturedAt: null,
    }));
    setGpsMessage('Map pin selected manually. GPS accuracy and capture time are not available for a manual point.');
  };

  const getDraftData = (source = form): PropertyDraftData => ({
    property_name: source.propertyName.trim(),
    property_category: source.category,
    accommodation_type: source.accommodationType,
    established_year: source.establishedYear,
    managed_by: source.managedBy,
    contact_person_name: source.contactName.trim(),
    primary_mobile: normalizeMobile(source.primaryMobile),
    alternate_mobile: source.alternateMobile.trim() ? normalizeMobile(source.alternateMobile) : '',
    whatsapp_contact: source.whatsappContact.trim() ? normalizeMobile(source.whatsappContact) : '',
    preferred_contact_hours: source.preferredContactHours.trim(),
    property_visiting_hours: source.propertyVisitingHours.trim(),
    description: source.description.trim(),
    location: {
      state: source.state.trim(),
      city: source.city.trim(),
      locality: source.locality.trim(),
      complete_address: source.address.trim(),
      building_door_number: source.buildingDoorNumber.trim(),
      pin_code: source.pinCode.trim(),
      landmark: source.landmark.trim(),
      latitude: source.latitude,
      longitude: source.longitude,
      gps_accuracy_meters: source.source === 'GPS' ? source.accuracy : null,
      location_source: source.source,
      location_captured_at: source.source === 'GPS' ? source.capturedAt : null,
      road_access_type: source.roadAccessType,
    },
    amenity_codes: [...new Set(source.amenityCodes)],
    amenity_settings: Object.fromEntries(
      Object.entries(source.amenitySettings).filter(([code]) => source.amenityCodes.includes(code)),
    ),
    nearby_facilities: source.nearbyFacilities.map((facility) => ({
      facility_code: facility.facilityCode,
      distance_code: facility.distanceCode,
    })),
    food: source.food,
    food_menu: (isFoodModulePage
      ? applyDefaultMealTimings(source.foodMenu, source.food.default_meal_timings)
      : source.foodMenu).map((entry) => ({
      day_of_week: entry.dayOfWeek,
      meal_type: entry.mealType,
      is_available: entry.isAvailable,
      dishes: entry.dishes,
      description: entry.description,
      dietary_type: entry.dietaryType,
      start_time: entry.startTime,
      end_time: entry.endTime,
      is_special: entry.isSpecial,
    })),
    rules: {
      full_day_access: source.rules.fullDayAccess,
      entry_time: source.rules.entryTime,
      exit_time: source.rules.exitTime,
      visitor_policy: source.rules.visitorPolicy,
      overnight_guest_policy: source.rules.overnightGuestPolicy,
      outside_food_policy: source.rules.outsideFoodPolicy,
      in_room_cooking_allowed: source.rules.inRoomCookingAllowed,
      smoking_allowed: source.rules.smokingAllowed,
      alcohol_allowed: source.rules.alcoholAllowed,
      pets_allowed: source.rules.petsAllowed,
      quiet_hours_start: source.rules.quietHoursStart,
      quiet_hours_end: source.rules.quietHoursEnd,
      notice_period_days: source.rules.noticePeriodDays,
      late_night_entry_policy: source.rules.lateNightEntryPolicy ?? null,
      night_shift_accommodation: source.rules.nightShiftAccommodation ?? false,
      family_visitors: source.rules.familyVisitors ?? false,
      visitor_registration: source.rules.visitorRegistration ?? false,
      food_delivery_allowed: source.rules.foodDeliveryAllowed ?? false,
      personal_refrigerator_allowed: source.rules.personalRefrigeratorAllowed ?? false,
      loud_music_allowed: source.rules.loudMusicAllowed ?? false,
      room_decorations_allowed: source.rules.roomDecorationsAllowed ?? false,
      personal_appliances_allowed: source.rules.personalAppliancesAllowed ?? false,
      room_sharing_changes_allowed: source.rules.roomSharingChangesAllowed ?? false,
      common_area_cleanliness_policy: source.rules.commonAreaCleanlinessPolicy ?? null,
      waste_disposal_policy: source.rules.wasteDisposalPolicy ?? null,
      minimum_stay: source.rules.minimumStay ?? null,
      minimum_stay_unit: source.rules.minimumStayUnit ?? null,
      rent_due_day: source.rules.rentDueDay ?? null,
      grace_period_days: source.rules.gracePeriodDays ?? null,
      electricity_charges_mode: source.rules.electricityChargesMode ?? null,
      water_charges_mode: source.rules.waterChargesMode ?? null,
      maintenance_charges_mode: source.rules.maintenanceChargesMode ?? null,
      deposit_refund_period_days: source.rules.depositRefundPeriodDays ?? null,
      early_checkout_policy: source.rules.earlyCheckoutPolicy ?? null,
      rent_refund_policy: source.rules.rentRefundPolicy ?? null,
      room_transfer_policy: source.rules.roomTransferPolicy ?? null,
      custom_rules: source.rules.customRules.map((rule) => ({
        title: rule.title.trim(),
        description: rule.description.trim(),
      })).filter((rule) => rule.title && rule.description).slice(0, 20),
    },
    service_timings: source.serviceTimings
      .filter((timing, index, timings) =>
        timing.timingMode !== 'NOT_APPLICABLE'
        && timings.findIndex((candidate) => candidate.serviceCode === timing.serviceCode) === index
      )
      .map((timing) => ({
      service_code: timing.serviceCode,
      timing_mode: timing.timingMode,
      start_time: timing.startTime,
      end_time: timing.endTime,
      schedule: timing.schedule,
      })),
  });

  const getInitialRegistrationData = (source = form): InitialPropertyRegistrationData => ({
    initial_registration: true,
    property_name: source.propertyName.trim(),
    property_category: source.category,
    contact_person_name: source.contactName.trim(),
    primary_mobile: normalizeMobile(source.primaryMobile),
    location: {
      state: source.state.trim(),
      city: source.city.trim(),
      locality: source.locality.trim(),
      complete_address: source.address.trim(),
      pin_code: source.pinCode.trim(),
      latitude: source.latitude === null ? null : Number(source.latitude.toFixed(6)),
      longitude: source.longitude === null ? null : Number(source.longitude.toFixed(6)),
      gps_accuracy_meters: source.source === 'GPS' ? source.accuracy : null,
      location_source: source.source,
      location_captured_at: source.source === 'GPS' ? source.capturedAt : null,
    },
  });

  const getPersistedDraftData = (): PropertyDraftData | InitialPropertyRegistrationData => (
    isApprovedProperty ? getDraftData() : getInitialRegistrationData()
  );

  const validateBasics = (): string | null => {
    if (form.propertyName.trim().length < 2 || form.propertyName.trim().length > 100) return 'Enter a PG name between 2 and 100 characters.';
    if (form.contactName.trim().length < 2 || form.contactName.trim().length > 100) return 'Enter the contact person name.';
    if (!/^\+91[6-9]\d{9}$/.test(normalizeMobile(form.primaryMobile))) return 'Enter a valid Indian mobile number.';
    if (form.alternateMobile.trim() && !/^\+91[6-9]\d{9}$/.test(normalizeMobile(form.alternateMobile))) return 'Enter a valid alternate Indian mobile number.';
    if (form.whatsappContact.trim() && !/^\+91[6-9]\d{9}$/.test(normalizeMobile(form.whatsappContact))) return 'Enter a valid WhatsApp number.';
    if (form.establishedYear !== null && (!Number.isInteger(form.establishedYear) || form.establishedYear < 1900 || form.establishedYear > 2100)) return 'Established year must be between 1900 and 2100.';
    if (form.description.length > 2000) return 'Description must be 2,000 characters or fewer.';
    return null;
  };

  const validateLocation = (): string | null => {
    if (!form.state.trim() || !form.city.trim() || !form.locality.trim() || !form.address.trim()) return 'State, city, locality, and complete address are required.';
    if (!/^\d{6}$/.test(form.pinCode.trim())) return 'Enter a valid six-digit PIN code.';
    if (form.latitude === null || form.longitude === null
      || !Number.isFinite(form.latitude) || !Number.isFinite(form.longitude)
      || form.latitude < -90 || form.latitude > 90 || form.longitude < -180 || form.longitude > 180) {
      return 'Capture GPS or place a valid property pin on the map.';
    }
    return null;
  };

  const validateFoodSettings = (): string | null => {
    if (!foodSettingsConfigured) return null;
    if (form.food.food_available && form.food.menu_configuration_mode === 'NOT_CONFIGURED') {
      return 'Configure the weekly menu or turn off food availability.';
    }
    const entries = isFoodModulePage
      ? applyDefaultMealTimings(createDefaultFoodMenu(form.foodMenu), form.food.default_meal_timings)
      : createDefaultFoodMenu(form.foodMenu);
    const availableMeals = entries.filter((entry) => entry.isAvailable);
    if (form.food.food_available && availableMeals.length === 0) return 'Enable at least one available meal in the weekly menu.';
    for (const entry of availableMeals) {
      if (entry.dishes.length === 0 || entry.dishes.some(dish => !dish.trim() || dish.length > 100)) return `Add at least one dish for ${entry.mealType.toLowerCase()}.`;
      if (!entry.startTime || !entry.endTime) return `Set start and end times for ${entry.mealType.toLowerCase()} meals.`;
      if (entry.startTime >= entry.endTime) return `Meal end time must be later than start time for ${entry.mealType.toLowerCase()}.`;
    }
    return null;
  };

  const validateRuleSettings = (): string | null => {
    if (!rulesSettingsConfigured) return null;
    if (!form.rules.fullDayAccess && (!form.rules.entryTime || !form.rules.exitTime)) {
      return 'Set entry and exit times, or enable 24-hour access.';
    }
    if (!Number.isInteger(form.rules.noticePeriodDays)
      || form.rules.noticePeriodDays < 0
      || form.rules.noticePeriodDays > 180) {
      return 'Notice period must be between 0 and 180 days.';
    }
    if (Boolean(form.rules.quietHoursStart) !== Boolean(form.rules.quietHoursEnd)
      || (form.rules.quietHoursStart && form.rules.quietHoursStart === form.rules.quietHoursEnd)) {
      return 'Set different start and end times for quiet hours, or leave both blank.';
    }
    return null;
  };
  const validateFoodAndRules = (): string | null => (
    validateFoodSettings() ?? validateRuleSettings()
  );
  const hasApprovedRevisionChanges = originalApprovalStatus === 'APPROVED'
    && initialDraftSnapshot.current !== null
    && initialPhotoSignature.current !== null
    && (
      configurationSnapshot.current.food !== foodSettingsConfigured
      || configurationSnapshot.current.rules !== rulesSettingsConfigured
      || initialDraftSnapshot.current !== JSON.stringify(form)
      || initialPhotoSignature.current !== getPhotoStateSignature(photos)
    );
  const saveFocusedModule = async () => {
    if (!propertyId || !isApprovedProperty) return;
    const section = focusedSection || 'basic';
    const moduleName: OwnerPropertyModuleName = section === 'food'
      ? 'FOOD'
      : section === 'rules'
        ? 'RULES'
        : section === 'facilities'
          ? 'FACILITIES'
          : 'PROPERTY_SETTINGS';
    const validation = section === 'basic'
      ? validateBasics()
      : section === 'location'
        ? validateLocation()
        : section === 'food'
          ? validateFoodSettings()
          : section === 'rules'
            ? validateRuleSettings()
            : null;
    if (validation) {
      setError(validation);
      return;
    }

    const data = getDraftData();
    let patch: Record<string, unknown>;
    if (section === 'basic') {
      patch = {
        property_name: data.property_name,
        property_category: data.property_category,
        accommodation_type: data.accommodation_type,
        established_year: data.established_year,
        managed_by: data.managed_by,
        contact_person_name: data.contact_person_name,
        primary_mobile: data.primary_mobile,
        alternate_mobile: data.alternate_mobile,
        whatsapp_contact: data.whatsapp_contact,
        preferred_contact_hours: data.preferred_contact_hours,
        property_visiting_hours: data.property_visiting_hours,
        description: data.description,
      };
    } else if (section === 'location') {
      patch = { location: data.location, nearby_facilities: data.nearby_facilities };
    } else if (section === 'food') {
      patch = {
        food: foodSettingsConfigured ? data.food : null,
        food_menu: foodSettingsConfigured ? data.food_menu : [],
      };
    } else if (section === 'rules') {
      patch = { rules: rulesSettingsConfigured ? data.rules : null };
    } else if (section === 'facilities') {
      patch = {
        amenity_codes: data.amenity_codes,
        amenity_settings: data.amenity_settings,
        service_timings: data.service_timings,
      };
    } else {
      patch = {};
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const expectedRevisionId = draftRevisionId ?? moduleRevisionId;
      const expectedRevisionUpdatedAt = draftRevisionId
        ? draftRevisionUpdatedAt
        : moduleRevisionUpdatedAt;
      if (!expectedRevisionId || !expectedRevisionUpdatedAt) {
        throw new Error('Revision metadata is unavailable. Reload the module before saving.');
      }
      const revision = await saveOwnerPropertyModule(
        propertyId,
        moduleName,
        expectedRevisionId,
        expectedRevisionUpdatedAt,
        patch,
      );
      setDraftRevisionId(revision.revisionId);
      setDraftRevisionUpdatedAt(revision.revisionUpdatedAt ?? null);
      initialDraftSnapshot.current = JSON.stringify(form);
      initialPhotoSignature.current = getPhotoStateSignature(photos);
      configurationSnapshot.current = { food: foodSettingsConfigured, rules: rulesSettingsConfigured };
      setNotice('Changes saved to your revision. Use Submit for Approval when all module changes are ready.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Property changes could not be saved.');
    } finally {
      setSaving(false);
    }
  };
  const submissionReady = !validateBasics()
    && !validateLocation()
    && (!isApprovedProperty || !validateFoodAndRules())
    && submissionPhotoCount >= 1
    && submissionPhotoCount <= 7
    && (!propertyId || activeUploads.length === 0)
    && declarationAccepted;

  const persistDraft = async (
    targetId: string | null,
    requestId: string,
    data: PropertyDraftData | InitialPropertyRegistrationData,
  ): Promise<string> => {
    let savedId = '';
    const operation = draftSaveQueue.current.then(async () => {
      savedId = await savePropertyDraft(targetId, requestId, data);
    });
    draftSaveQueue.current = operation.catch(() => undefined);
    await operation;
    return savedId;
  };

  const saveDraft = async (): Promise<string | null> => {
    setSaving(true);
    setError('');
    try {
      const savedId = await persistDraft(propertyId, draftRequestId, getPersistedDraftData());
      setPropertyId(savedId);
      const revisionStatus = await getOwnerPropertyRevisionStatus(savedId);
      setDraftRevisionId(revisionStatus?.draftRevisionId ?? null);
      setDraftRevisionUpdatedAt(null);
      return savedId;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Draft could not be saved.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const openNewWizard = async () => {
    try {
      const identity = await getOwnerIdentity();
      if (identity.effectiveApprovedVerification?.status !== 'APPROVED') {
        setError('Complete owner identity verification before adding a property.');
        navigate('/owner/profile');
        return;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Owner identity verification could not be checked.');
      return;
    }
    rememberListing();
    // Add PG explicitly starts a new form; saved registrations have their own Resume action.
    restoredUserId.current = auth.user?.id ?? null;
    setSavedRegistrationAvailable(false);
    photosRef.current.forEach((item) => {
      if (item.localUrl) URL.revokeObjectURL(item.localUrl);
    });
    setPropertyId(null);
    setDraftRevisionId(null);
    setDraftRevisionUpdatedAt(null);
    setModuleRevisionId(null);
    setModuleRevisionUpdatedAt(null);
    setServerDraftStarted(false);
    initialDraftSnapshot.current = null;
    initialPhotoSignature.current = null;
    setOriginalApprovalStatus(null);
    setEditingExisting(false);
    setFocusedSection('');
    setSameWhatsappAsMobile(false);
    setDraftRequestId(crypto.randomUUID());
    setForm({
      ...EMPTY_FORM(),
      contactName: auth.profile?.full_name ?? '',
      primaryMobile: auth.profile?.mobile_number ?? '',
    });
    setPhotos([]);
    setStep(1);
    setError('');
    setNotice('');
    setDeclarationAccepted(false);
    setGeolocationAttempted(false);
    setWizardOpen(true);
    setSearchParams({ wizard: '1' });
  };

  const closeWizard = () => {
    if (onModuleClose) { onModuleClose(); return; }
    if (editingExisting || editingPropertyId) { navigate(`/owner/properties/${propertyId || editingPropertyId}/edit`); return; }
    if (auth.user) {
      try {
        localStorage.removeItem(`${WIZARD_STORAGE_PREFIX}${auth.user.id}`);
      } catch {
        setError('Saved form data could not be cleared from this device.');
      }
    }
    setWizardOpen(false);
    setSearchParams({});
    setError('');
    setRefreshVersion((value) => value + 1);
  };

  const moveToStep = async (nextStep: number) => {
    setError('');
    let shouldSaveServerDraft = false;
    if (step === 1 && nextStep > step) {
      const validation = validateBasics();
      if (validation) {
        setError(validation);
        return;
      }
      shouldSaveServerDraft = editingExisting || propertyId !== null;
    }
    if (step === 2 && nextStep > step) {
      const validation = validateLocation();
      if (validation) {
        setError(validation);
        return;
      }
      shouldSaveServerDraft = editingExisting || propertyId !== null;
    }
    if (isApprovedProperty && step === 5 && nextStep > step) {
      const validation = validateFoodAndRules();
      if (validation) {
        setError(validation);
        return;
      }
      shouldSaveServerDraft = editingExisting || propertyId !== null;
    }
    if (step >= 3 && nextStep > step && (editingExisting || propertyId !== null)) {
      shouldSaveServerDraft = true;
    }
    if (nextStep < step && (editingExisting || propertyId !== null)) shouldSaveServerDraft = true;
    if (shouldSaveServerDraft && !await saveDraft()) return;
    setStepDirection(nextStep < step ? -1 : 1);
    setStep(nextStep);
  };

  const uploadPhotoItem = async (
    originalItem: WizardPhoto,
    savedId: string,
    prepareFile: boolean,
    revisionId = draftRevisionId,
  ): Promise<boolean> => {
    const localId = originalItem.photo.id;
    let item = originalItem;
    const originalFile = item.file;
    let uploadPhotoId = localId;
    try {
      if (!originalFile) throw new Error('Select this photograph again to retry its upload.');
      let uploadFile: File = originalFile;
      if (prepareFile) {
        setPhotos((current) => current.map((photo) => photo.photo.id === localId
          ? { ...photo, state: 'PROCESSING', error: undefined }
          : photo));
        const safeFile = await preparePropertyImage(uploadFile);
        uploadFile = safeFile;
        const localUrl = URL.createObjectURL(safeFile);
        if (item.localUrl) URL.revokeObjectURL(item.localUrl);
        item = {
          ...item,
          file: safeFile,
          localUrl,
          photo: {
            ...item.photo,
            contentType: safeFile.type,
            fileSizeBytes: safeFile.size,
          },
        };
        setPhotos((current) => current.map((photo) => photo.photo.id === localId ? item : photo));
      }

      setPhotos((current) => current.map((photo) => photo.photo.id === localId
        ? { ...photo, state: 'UPLOADING', progress: 0, error: undefined }
        : photo));
      const requestedPhotoId = item.photo.uploadStatus === 'PENDING' && !localId.startsWith('local-')
        ? localId
        : undefined;
      const upload = await createPhotoUploadUrl(
        savedId,
        uploadFile.type,
        uploadFile.size,
        requestedPhotoId,
        item.replacementOf,
        revisionId ?? undefined,
      );
      uploadPhotoId = upload.photoId;
      setPhotos((current) => current.map((photo) => photo.photo.id === localId
        ? { ...photo, photo: { ...photo.photo, id: upload.photoId, uploadStatus: 'PENDING', uploadExpiresAt: upload.expiresAt ?? null } }
        : photo));
      await putImageWithProgress(upload.uploadUrl, uploadFile, upload.requiredHeaders, (progress) => {
        setPhotos((current) => current.map((photo) => photo.photo.id === upload.photoId || photo.photo.id === localId
          ? { ...photo, progress }
          : photo));
      });
      setPhotos((current) => current.map((photo) => photo.photo.id === upload.photoId
        ? { ...photo, state: 'CONFIRMING' }
        : photo));
      const confirmation = await confirmPhotoUpload(upload.photoId, revisionId ?? undefined);
      applyPhotoConfirmation(item, upload.photoId, confirmation);
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Photograph upload failed.';
      const reservationExpired = reason instanceof PropertyFunctionError
        && ['upload_reservation_expired', 'upload_not_retryable'].includes(reason.code);
      const failedPermanently = reason instanceof PropertyFunctionError
        && ['duplicate_image', 'photo_limit_reached', 'invalid_image_content', 'invalid_image_size'].includes(reason.code);
      const retryPhotoId = reservationExpired ? `local-${crypto.randomUUID()}` : uploadPhotoId;
      setPhotos((current) => current.map((photo) => photo.photo.id === localId || photo.photo.id === uploadPhotoId
        ? {
            ...photo,
            photo: uploadPhotoId === localId
              ? reservationExpired
                ? { ...photo.photo, id: retryPhotoId, uploadStatus: 'PENDING', uploadExpiresAt: null }
                : failedPermanently ? { ...photo.photo, uploadStatus: 'FAILED', uploadExpiresAt: null } : photo.photo
              : {
                ...photo.photo,
                id: retryPhotoId,
                uploadStatus: failedPermanently ? 'FAILED' : 'PENDING',
                ...(failedPermanently || reservationExpired ? { uploadExpiresAt: null } : {}),
              },
            state: 'FAILED',
            error: message,
            retryable: !failedPermanently,
          }
        : photo));
      return false;
    }
  };

  const uploadPhotoFiles = async (files: File[]) => {
    if (saving || uploadLock.current || !files.length) return;
    if (files.length + photoCapacityUsed > 7) {
      setError('Only seven photographs may be reserved or uploaded for one property. Remove a photograph or wait for an expired upload to clear.');
      return;
    }
    if (!propertyId) {
      const nextOrder = Math.max(-1, ...photosRef.current.map((item) => item.photo.sortOrder)) + 1;
      const queued = files.map((file, index): WizardPhoto => ({
        photo: {
          id: `local-${crypto.randomUUID()}`,
          objectKey: '',
          contentType: file.type,
          fileSizeBytes: file.size,
          sortOrder: nextOrder + index,
          isCover: photosRef.current.length === 0 && index === 0,
          uploadStatus: 'PENDING',
        },
        state: 'QUEUED',
        file,
        localUrl: URL.createObjectURL(file),
        progress: 0,
      }));
      setPhotos((current) => [...current, ...queued]);
      setError('');
      return;
    }
    uploadLock.current = true;
    setSaving(true);
    setError('');
    const savedId = propertyId;
    const queued = files.map((file, index): WizardPhoto => ({
          photo: {
            id: `local-${crypto.randomUUID()}`,
            objectKey: '',
            contentType: file.type,
            fileSizeBytes: file.size,
            sortOrder: Math.max(-1, ...photosRef.current.map((item) => item.photo.sortOrder)) + index + 1,
            isCover: false,
            uploadStatus: 'PENDING',
          },
          state: 'QUEUED',
          file,
          localUrl: URL.createObjectURL(file),
          progress: 0,
        }));
    setPhotos((current) => [...current, ...queued]);
    try {
      const revisionId = await ensurePhotoRevision();
      await runWithConcurrency(queued, PHOTO_UPLOAD_CONCURRENCY, async (item) => {
        await uploadPhotoItem(item, savedId, false, revisionId);
      });
      await synchronizePhotoOrder(savedId, undefined, undefined, revisionId);
    } finally {
      uploadLock.current = false;
      setSaving(false);
    }
  };

  const addPhotoFiles = async (fileList: FileList | File[] | null) => {
    if (saving || uploadLock.current || !fileList || !fileList.length) return;
    const files = Array.from(fileList);
    const availableSlots = Math.max(0, 7 - photoCapacityUsed);
    if (availableSlots === 0) {
      setError('This property already has seven reserved or uploaded photographs. Remove one before adding another.');
      return;
    }
    if (files.length > availableSlots) {
      setOverflowFiles(files);
      setOverflowSelection(files.map((_, index) => index).slice(0, availableSlots));
      setError('');
      return;
    }
    await uploadPhotoFiles(files);
  };

  const startCamera = () => {
    setPropertyCompressorMode('camera');
    setPropertyCompressorOpen(true);
  };

  const closeCamera = () => {
    cameraCaptures.forEach((capture) => URL.revokeObjectURL(capture.url));
    setCameraCaptures([]);
    setCameraError('');
    setCameraOpen(false);
  };

  const captureCameraPhoto = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth < 1 || video.videoHeight < 1) {
      setCameraError('The camera is not ready yet. Wait for the preview and try again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setCameraError('The camera image could not be captured. Use the device camera picker instead.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      setCameraError('The camera image could not be encoded. Try again or use the device camera picker.');
      return;
    }
    const file = new File([blob], `property-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
    setCameraCaptures((current) => [...current, { file, url: URL.createObjectURL(file) }]);
    setCameraError('');
  };

  const addCameraCaptures = async () => {
    const captures = [...cameraCaptures];
    cameraCaptures.forEach((capture) => URL.revokeObjectURL(capture.url));
    setCameraCaptures([]);
    setCameraOpen(false);
    await addPhotoFiles(captures.map((capture) => capture.file));
  };

  const removeCameraCapture = (index: number) => {
    const capture = cameraCaptures[index];
    if (capture) URL.revokeObjectURL(capture.url);
    setCameraCaptures((current) => current.filter((_, captureIndex) => captureIndex !== index));
  };

  const synchronizePhotoOrder = async (
    savedId = propertyId,
    preferredCoverId?: string,
    excludedPhotoId?: string,
    revisionId = draftRevisionId,
  ) => {
    if (!savedId) return;
    try {
      const result = await listOwnerProperties(1, 0, savedId);
      const property = result.items[0];
      const orderedIds = (property?.photos ?? [])
        .filter((photo) => photo.uploadStatus === 'VERIFIED' && photo.id !== excludedPhotoId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((photo) => photo.id);
      if (!orderedIds.length) return;
      const coverId = preferredCoverId && orderedIds.includes(preferredCoverId)
        ? preferredCoverId
        : property?.photos.find((photo) => photo.isCover && orderedIds.includes(photo.id))?.id ?? orderedIds[0];
      await updatePropertyPhotos(savedId, orderedIds, coverId, revisionId ?? undefined);
      setPhotos((current) => current.map((item) => ({
        ...item,
        photo: {
          ...item.photo,
          isCover: item.photo.id === coverId,
          sortOrder: orderedIds.indexOf(item.photo.id) >= 0 ? orderedIds.indexOf(item.photo.id) : item.photo.sortOrder,
        },
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Photograph order could not be saved.');
    }
  };

  const ensurePhotoRevision = async (): Promise<string | undefined> => {
    if (!propertyId) return undefined;
    if (!isApprovedProperty || draftRevisionId) return draftRevisionId ?? undefined;
    if (!moduleRevisionId || !moduleRevisionUpdatedAt) {
      throw new Error('Revision metadata is unavailable. Reload the module before saving.');
    }
    const revision = await saveOwnerPropertyModule(
      propertyId,
      'PROPERTY_SETTINGS',
      moduleRevisionId,
      moduleRevisionUpdatedAt,
      {},
    );
    setDraftRevisionId(revision.revisionId);
    setDraftRevisionUpdatedAt(revision.revisionUpdatedAt ?? null);
    return revision.revisionId;
  };

  const applyPhotoConfirmation = (
    item: WizardPhoto,
    photoId: string,
    confirmation: Awaited<ReturnType<typeof confirmPhotoUpload>>,
  ) => {
    const replacedPhotoId = confirmation.replacedPhotoId ?? item.replacementOf;
    if (replacedPhotoId) {
      const replacedItem = photosRef.current.find((photo) => photo.photo.id === replacedPhotoId);
      if (replacedItem?.localUrl) URL.revokeObjectURL(replacedItem.localUrl);
      setPhotos((current) => current.filter((photo) => photo.photo.id !== replacedPhotoId));
    }
    setPhotos((current) => current.map((photo) => photo.photo.id === photoId || photo.photo.id === item.photo.id
      ? {
        ...photo,
        photo: { ...photo.photo, id: photoId, uploadStatus: 'VERIFIED', uploadExpiresAt: null },
        state: 'VERIFIED',
        progress: 100,
        error: undefined,
        retryable: undefined,
      }
      : photo));
  };

  const retryPhoto = async (item: WizardPhoto) => {
    if (!propertyId || !item.file || uploadLock.current) {
      setError('Select this photograph again to retry its upload.');
      return;
    }
    uploadLock.current = true;
    setSaving(true);
    setError('');
    try {
      if (item.photo.uploadStatus === 'PENDING' && !item.photo.id.startsWith('local-')) {
        try {
          const confirmation = await confirmPhotoUpload(item.photo.id, draftRevisionId ?? undefined);
          applyPhotoConfirmation(item, item.photo.id, confirmation);
          await synchronizePhotoOrder(propertyId);
          return;
        } catch (reason) {
          if (!(reason instanceof PropertyFunctionError)
            || !['object_missing', 'object_unreadable', 'upload_not_pending'].includes(reason.code)) {
            throw reason;
          }
          if (reason.code === 'upload_not_pending') {
            await deletePhoto(item.photo.id, draftRevisionId ?? undefined);
            const retryItem: WizardPhoto = {
              ...item,
              photo: { ...item.photo, id: `local-${crypto.randomUUID()}`, uploadStatus: 'PENDING' },
              replacementOf: item.replacementOf,
              state: 'QUEUED',
              error: undefined,
            };
            setPhotos((current) => current.map((photo) => photo.photo.id === item.photo.id ? retryItem : photo));
            if (await uploadPhotoItem(retryItem, propertyId, false)) {
              await synchronizePhotoOrder(propertyId);
            }
            return;
          }
        }
      }
      if (await uploadPhotoItem(item, propertyId, false)) {
        await synchronizePhotoOrder(propertyId);
      }
    } catch (reason) {
      const permanentlyFailed = reason instanceof PropertyFunctionError
        && ['duplicate_image', 'photo_limit_reached', 'invalid_image_content', 'invalid_image_size'].includes(reason.code);
      setPhotos((current) => current.map((photo) => photo.photo.id === item.photo.id
        ? {
          ...photo,
          state: 'FAILED',
          error: reason instanceof Error ? reason.message : 'Photograph upload failed.',
          retryable: !permanentlyFailed,
        }
        : photo));
      setError(reason instanceof Error ? reason.message : 'Photograph upload failed.');
    } finally {
      uploadLock.current = false;
      setSaving(false);
    }
  };

  const retryAllPhotos = async () => {
    if (!propertyId || uploadLock.current) return;
    const failed = photos.filter((item) => item.state === 'FAILED' && item.file && item.retryable !== false);
    if (!failed.length) return;
    uploadLock.current = true;
    setSaving(true);
    setError('');
    try {
      await runWithConcurrency(failed, PHOTO_UPLOAD_CONCURRENCY, async (item) => {
        if (item.photo.uploadStatus === 'PENDING' && !item.photo.id.startsWith('local-')) {
          try {
            const confirmation = await confirmPhotoUpload(item.photo.id, draftRevisionId ?? undefined);
            applyPhotoConfirmation(item, item.photo.id, confirmation);
            return;
          } catch (reason) {
            if (!(reason instanceof PropertyFunctionError)
              || !['object_missing', 'object_unreadable'].includes(reason.code)) {
              const permanentlyFailed = reason instanceof PropertyFunctionError
                && ['duplicate_image', 'photo_limit_reached', 'invalid_image_content', 'invalid_image_size'].includes(reason.code);
              setPhotos((current) => current.map((photo) => photo.photo.id === item.photo.id
                ? {
                  ...photo,
                  state: 'FAILED',
                  error: reason instanceof Error ? reason.message : 'Photograph confirmation failed.',
                  retryable: !permanentlyFailed,
                }
                : photo));
              return;
            }
          }
        }
        await uploadPhotoItem(item, propertyId, false);
      });
      await synchronizePhotoOrder(propertyId);
    } finally {
      uploadLock.current = false;
      setSaving(false);
    }
  };

  const removePhoto = async (item: WizardPhoto) => {
    if (item.photo.id.startsWith('local-')) {
      if (item.localUrl) URL.revokeObjectURL(item.localUrl);
      setPhotos((current) => {
        const remaining = current
          .filter((photo) => photo.photo.id !== item.photo.id)
          .sort((left, right) => left.photo.sortOrder - right.photo.sortOrder);
        const hasCover = remaining.some((photo) => photo.photo.isCover);
        return remaining.map((photo, index) => ({
          ...photo,
          photo: {
            ...photo.photo,
            sortOrder: index,
            isCover: hasCover ? photo.photo.isCover : index === 0,
          },
        }));
      });
      return;
    }
    if (!propertyId) return;
    setSaving(true);
    setError('');
    try {
      const revisionId = await ensurePhotoRevision();
      await deletePhoto(item.photo.id, revisionId);
      if (item.localUrl) URL.revokeObjectURL(item.localUrl);
      setPhotos((current) => {
        const remaining = current.filter((photo) => photo.photo.id !== item.photo.id);
        const verified = remaining
          .filter((photo) => photo.state === 'VERIFIED')
          .sort((a, b) => a.photo.sortOrder - b.photo.sortOrder);
        const coverId = item.photo.isCover
          ? verified[0]?.photo.id
          : verified.find((photo) => photo.photo.isCover)?.photo.id ?? verified[0]?.photo.id;
        return remaining.map((photo) => {
          const order = verified.findIndex((candidate) => candidate.photo.id === photo.photo.id);
          return {
            ...photo,
            photo: {
              ...photo.photo,
              ...(order >= 0 ? { sortOrder: order, isCover: photo.photo.id === coverId } : {}),
            },
          };
        });
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Photograph could not be removed.');
    } finally {
      setSaving(false);
    }
  };

  const movePhoto = async (photoId: string, direction: -1 | 1) => {
    const ordered = [...photos].sort((a, b) => a.photo.sortOrder - b.photo.sortOrder);
    const index = ordered.findIndex((item) => item.photo.id === photoId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    setPhotos(ordered.map((item, photoIndex) => ({
      ...item,
      photo: { ...item.photo, sortOrder: photoIndex },
    })));
    const ids = ordered.filter((item) => item.state === 'VERIFIED').map((item) => item.photo.id);
    const coverId = ordered.find((item) => item.photo.isCover)?.photo.id ?? ids[0];
    if (propertyId && ids.length && coverId) {
      try {
        const revisionId = await ensurePhotoRevision();
        await updatePropertyPhotos(propertyId, ids, coverId, revisionId);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Photograph order could not be saved.');
      }
    }
  };

  const chooseCover = async (photoId: string) => {
    if (!propertyId) {
      setPhotos((current) => current.map((item) => ({
        ...item,
        photo: { ...item.photo, isCover: item.photo.id === photoId },
      })));
      return;
    }
    const ids = [...verifiedPhotos]
      .sort((a, b) => a.photo.sortOrder - b.photo.sortOrder)
      .map((item) => item.photo.id);
    try {
      const revisionId = await ensurePhotoRevision();
      await updatePropertyPhotos(propertyId, ids, photoId, revisionId);
      setPhotos((current) => current.map((item) => ({
        ...item,
        photo: { ...item.photo, isCover: item.photo.id === photoId },
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Cover photograph could not be saved.');
    }
  };

  const replacePhoto = async (target: WizardPhoto, file: File | undefined) => {
    setReplaceTarget(null);
    if (!file || !target) return;
    if (!propertyId) {
      const localId = `local-${crypto.randomUUID()}`;
      const replacement: WizardPhoto = {
        photo: {
          id: localId,
          objectKey: '',
          contentType: file.type,
          fileSizeBytes: file.size,
          sortOrder: target.photo.sortOrder,
          isCover: target.photo.isCover,
          uploadStatus: 'PENDING',
        },
        state: 'QUEUED',
        file,
        localUrl: URL.createObjectURL(file),
        progress: 0,
      };
      if (target.localUrl) URL.revokeObjectURL(target.localUrl);
      setPhotos((current) => current.map((item) => item.photo.id === target.photo.id ? replacement : item));
      setError('');
      return;
    }
    if (uploadLock.current) return;
    uploadLock.current = true;
    setSaving(true);
    setError('');
    let replacement: WizardPhoto | null = null;
    const targetIsPersisted = !target.photo.id.startsWith('local-');
    const replaceVerifiedPhoto = targetIsPersisted && target.state === 'VERIFIED';
    try {
      const revisionId = await ensurePhotoRevision();
      const safeFile = await preparePropertyImage(file);
      if (targetIsPersisted && !replaceVerifiedPhoto) {
        await deletePhoto(target.photo.id, revisionId);
      }

      const localId = `local-${crypto.randomUUID()}`;
      replacement = {
        photo: {
          id: localId,
          objectKey: '',
          contentType: safeFile.type,
          fileSizeBytes: safeFile.size,
          sortOrder: target.photo.sortOrder,
          isCover: target.photo.isCover,
          uploadStatus: 'PENDING',
        },
        state: 'QUEUED',
        file: safeFile,
        localUrl: URL.createObjectURL(safeFile),
        replacementOf: replaceVerifiedPhoto ? target.photo.id : undefined,
        progress: 0,
      };
      if (!replaceVerifiedPhoto && target.localUrl) {
        URL.revokeObjectURL(target.localUrl);
      }
      setPhotos((current) => [
        ...current.filter((item) => replaceVerifiedPhoto || item.photo.id !== target.photo.id),
        replacement!,
      ]);
      if (!await uploadPhotoItem(replacement, propertyId, false, revisionId)) {
        setError(photosRef.current.find((item) => item.photo.id === localId)?.error ?? 'Photograph replacement failed.');
        return;
      }
      await synchronizePhotoOrder(propertyId, undefined, undefined, revisionId);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Photograph replacement failed.';
      setError(message);
      if (replacement) {
        setPhotos((current) => current.map((item) => item.photo.id === replacement?.photo.id
          ? {
            ...item,
            state: 'FAILED',
            error: message,
          }
          : item));
      }
    } finally {
      uploadLock.current = false;
      setSaving(false);
    }
  };

  const finishSubmit = async () => {
    if (originalApprovalStatus === 'APPROVED' && !hasApprovedRevisionChanges) {
      setError('Make at least one change before submitting an update for approval.');
      return;
    }
    const basicError = validateBasics();
    const locationError = validateLocation();
    const foodError = isApprovedProperty ? validateFoodAndRules() : null;
    if (basicError || locationError || foodError) {
      setError(basicError || locationError || foodError || 'Property information is incomplete.');
      return;
    }
    const photosReadyToSubmit = propertyId
      ? verifiedCount
      : photos.filter((item) => Boolean(item.file)).length;
    if (photosReadyToSubmit < 1 || photosReadyToSubmit > 7) {
      setError(photosReadyToSubmit < 1
        ? 'Upload at least one verified photograph before submitting.'
        : 'Remove photographs until no more than seven verified images remain.');
      setStep(3);
      return;
    }
    if (!declarationAccepted) {
      setError('Confirm that the property details are accurate and you are authorized to manage it.');
      return;
    }
    if (uploadLock.current || (propertyId && activeUploads.length)) {
      setError('Wait for photograph uploads to finish before submitting.');
      return;
    }
    if (!editingExisting && !propertyId && auth.user) {
      try {
        const metadata: WizardResumeMetadata = {
          version: 3,
          propertyId: null,
          draftRequestId,
          step,
          savedAt: Date.now(),
          initialForm: getInitialRegistrationForm(form),
          localPhotoCount: photos.filter((item) => item.file).length,
          declarationAccepted,
          serverDraftStarted: true,
        };
        localStorage.setItem(`${WIZARD_STORAGE_PREFIX}${auth.user.id}`, JSON.stringify(metadata));
        setServerDraftStarted(true);
      } catch {
        setError('The submission recovery data could not be saved on this device. Keep this page open and retry.');
        return;
      }
    }
    setSaving(true);
    setError('');
    setSubmissionProgress({ percent: 10, stage: 'Validating property information' });
    try {
      setSubmissionProgress({ percent: 25, stage: 'Saving property details' });
      const savedId = await persistDraft(propertyId, draftRequestId, getPersistedDraftData());
      setPropertyId(savedId);
      setServerDraftStarted(true);
      if (!propertyId) {
        const pendingPhotos = photos.filter((item) => item.file && item.state !== 'VERIFIED');
        if (pendingPhotos.length) {
          setSubmissionProgress({ percent: 45, stage: 'Uploading and verifying photographs' });
          const failedUploads: string[] = [];
          await runWithConcurrency(pendingPhotos, PHOTO_UPLOAD_CONCURRENCY, async (item) => {
            if (!await uploadPhotoItem(item, savedId, true)) failedUploads.push(item.photo.id);
          });
          if (failedUploads.length) {
            setStep(3);
            throw new Error('Some photographs could not be uploaded. Retry or replace them before submitting.');
          }
        }
      }
      setSubmissionProgress({ percent: 65, stage: 'Checking verified photograph references' });
      await synchronizePhotoOrder(savedId);
      setSubmissionProgress({ percent: 85, stage: 'Creating the approval request' });
      await submitProperty(savedId);
      setSubmissionProgress({ percent: 100, stage: 'Submission confirmed' });
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      setNotice('Your PG has been submitted for review. It will appear in Explore after both property approval and location verification.');
      setWizardOpen(false);
      if (auth.user) {
        try {
          localStorage.removeItem(`${WIZARD_STORAGE_PREFIX}${auth.user.id}`);
        } catch {
          setError('Submission succeeded, but saved form data could not be cleared from this device.');
        }
      }
      setSearchParams({});
      setRefreshVersion((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Property could not be submitted.');
    } finally {
      setSaving(false);
      setSubmissionProgress(null);
    }
  };

  const stepTitles = [
    'Basic Information',
    'Location',
    'Property Photos',
    'Basic Facilities',
    'Food & House Rules',
    'Review & Submit',
  ];
  const progressStep = isApprovedProperty ? step : Math.min(step, 3);
  const progressTotal = isApprovedProperty ? 6 : 3;
  const progressPercent = Math.round(progressStep / progressTotal * 100);
  const isFacilityEditor = isApprovedProperty && focusedSection === 'facilities' && step === 4;
  const isRulesEditor = isApprovedProperty && focusedSection === 'rules' && step === 5;

  useEffect(() => {
    if (!isFacilityEditor) return;
    setFacilityEditorTab('facilities');
    setFacilityCategoryOverrides({});
  }, [isFacilityEditor, propertyId]);

  useEffect(() => {
    if (!isRulesEditor) return;
    setRulesAccessExpanded(true);
    setRulesPoliciesExpanded(false);
  }, [isRulesEditor, propertyId]);

  useEffect(() => {
    setCustomRuleKeys((current) => {
      const count = form.rules.customRules.length;
      if (current.length === count) return current;
      const next = current.slice(0, count);
      while (next.length < count) next.push(crypto.randomUUID());
      return next;
    });
  }, [form.rules.customRules.length]);

  if (editingPropertyId && !wizardOpen) return <section className="space-y-4 p-4"><Link to={`/owner/properties/${editingPropertyId}/edit`} className="inline-flex min-h-11 items-center text-emerald-700">Back to property modules</Link>{loadError ? <p role="alert">{loadError}</p> : <div role="status" className="h-40 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800">Loading module?</div>}<Link to={`/owner/floors-beds/${editingPropertyId}`} className="block min-h-11 text-emerald-700">Manage Beds independently</Link></section>;

  if (wizardOpen) {
    return (
      <HomeEntranceContext.Provider value={enteredAt}><section className={`mx-auto w-full max-w-3xl space-y-5 pb-24 ${isRulesEditor ? 'op-page op-wizard op-rules-editor-page' : isFacilityEditor ? 'op-page op-wizard op-facility-editor-page' : isFoodModulePage ? 'op-page op-food-editor food-reference-editor' : !isApprovedProperty ? 'op-page op-wizard' : ''}`}>
        {submissionProgress && (
          <div className="fixed inset-0 z-[120] grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="submission-progress-title">
            <section className="w-full max-w-md rounded-2xl bg-white p-5 text-center dark:bg-[#111827]">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#047857]" />
              <h2 id="submission-progress-title" className="mt-3 font-semibold">Submitting property</h2>
              <p className="mt-2 text-sm text-[#64748B]">{submissionProgress.stage}</p>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full bg-[#047857] transition-[width]" style={{ width: `${submissionProgress.percent}%` }} />
              </div>
              <p className="mt-2 text-xs text-[#64748B]">{submissionProgress.percent}%</p>
            </section>
          </div>
        )}
        {isApprovedProperty ? !isFoodModulePage && (
          isRulesEditor ? <>
            <header className="op-wizard-header op-rules-wizard-header">
              <button type="button" onClick={closeWizard} aria-label="Back to property modules"><ArrowLeft size={21} /></button>
              <h1><HomeText>Edit Property</HomeText><small>Step {step} of {progressTotal}</small></h1>
            </header>
            <ol className="op-steps op-facility-progress op-rules-progress" aria-label="Property edit progress">
              {stepTitles.map((label, index) => <li key={label} aria-current={progressStep === index + 1 ? 'step' : undefined} className={progressStep >= index + 1 ? 'is-complete' : ''}>
                <span>{progressStep > index + 1 ? <Check size={16} /> : index + 1}</span>
                <strong className="sr-only"><HomeText>{label}</HomeText></strong>
              </li>)}
            </ol>
          </> : isFacilityEditor ? <>
            <header className="op-wizard-header op-facility-wizard-header">
              <button type="button" onClick={closeWizard} aria-label="Back to property modules"><ArrowLeft size={21} /></button>
              <h1><HomeText>Edit Property</HomeText><small>Step {step} of {progressTotal}</small></h1>
            </header>
            <ol className="op-steps op-facility-progress" aria-label="Property edit progress">
              {stepTitles.map((label, index) => <li key={label} aria-current={progressStep === index + 1 ? 'step' : undefined} className={progressStep >= index + 1 ? 'is-complete' : ''}>
                <span>{progressStep > index + 1 ? <Check size={16} /> : index + 1}</span>
                <strong className="sr-only"><HomeText>{label}</HomeText></strong>
              </li>)}
            </ol>
          </> : <>
            <button type="button" onClick={closeWizard} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#047857]">
              <ArrowLeft className="h-4 w-4" /> Property modules
            </button>
            <header className="rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#374151] dark:bg-[#111827]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#047857]">
                Edit property · Step {step} of {progressTotal}
              </p>
              <h1 className="mt-1 text-xl font-bold">{stepTitles[step - 1]}</h1>
            </header>
          </>
        ) : <>
          <header className="op-wizard-header">
            <button type="button" onClick={closeWizard} aria-label="Back to My Properties"><ArrowLeft size={21} /></button>
            <h1><HomeText>Add PG</HomeText><small>Step {progressStep} of 3</small></h1>
          </header>
          <ol className="op-steps" aria-label="Registration progress">
            {['Basic Info', 'Location', 'Photos'].map((label, index) => <li key={label} aria-current={progressStep === index + 1 ? 'step' : undefined} className={progressStep >= index + 1 ? 'is-complete' : ''}>
              <span>{progressStep > index + 1 ? <Check size={16} /> : index + 1}</span><strong><HomeText>{label}</HomeText></strong>
            </li>)}
          </ol>
        </>}



        {isFoodModulePage && isApprovedProperty && focusedSection === 'food' && (
          <div className="owner-food-editor-tabs rounded-2xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-[#111827]" role="tablist" aria-label="Food editor sections">
            {([
              ['settings', 'Settings'],
              ['timings', 'Meal Timings'],
              ['menu', 'Weekly Menu'],
              ['facilities', 'Food Facilities'],
            ] as const).map(([tab, label]) => (
              <button
                key={tab}
                ref={foodEditorTab === tab ? selectedFoodTabRef : undefined}
                type="button"
                role="tab"
                aria-selected={foodEditorTab === tab}
                onClick={() => { setFoodEditorTab(tab); onFoodTabChange?.(tab); }}
                className={`min-h-11 rounded-xl px-2 text-xs font-semibold sm:text-sm ${
                  foodEditorTab === tab
                    ? 'bg-[#047857] text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className={isFoodModulePage ? "food-reference-scroll" : "contents"}>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}
        <div key={step} className={!isApprovedProperty ? 'op-step-content' : undefined} style={{ '--slide-x': `${stepDirection * 12}px` } as React.CSSProperties}>
        {step === 1 && (
          <HomeSection className="op-form-panel space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#374151] dark:bg-[#111827]">
            <div>
              <h2 className="text-lg font-semibold"><HomeText>Basic Information</HomeText></h2>
              <p className="mt-1 text-sm text-[#64748B]">Enter the essential details about your PG.</p>
            </div>
            <label className="block text-sm font-medium"><span className="op-field-label"><Building2 size={17} /><HomeText>PG Name *</HomeText></span>
              <input placeholder="Enter your PG name" maxLength={100} aria-invalid={error.startsWith('Enter a PG name')} value={form.propertyName} onChange={(event) => updateForm('propertyName', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              {error.startsWith('Enter a PG name') && <span className="op-field-error" role="alert">{error}</span>}
            </label>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">PG category *</legend>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ["Men's PG", 'Men’s PG', Users],
                  ["Women's PG", 'Women’s PG', Users],
                  ['Co-living', 'Co-living', Building2],
                ] as const).map(([category, label, Icon]) => {
                  const selected = form.category === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateForm('category', category)}
                      className={`op-category flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border p-2 text-center text-xs font-semibold transition-colors motion-reduce:transition-none ${selected ? 'border-[#047857] bg-[#ECFDF5] text-[#047857] dark:bg-emerald-950/30 dark:text-emerald-300' : 'border-[#E2E8F0] bg-white dark:border-[#374151] dark:bg-[#111827]'}`}
                    >
                      <Icon className="h-6 w-6" aria-hidden="true" />
                      <HomeText>{label}</HomeText>{selected && <Check className="op-category-check" size={14} />}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="block text-sm font-medium"><span className="op-field-label"><UserRound size={17} /><HomeText>Contact Person *</HomeText></span>
              <input placeholder="Enter contact person name" maxLength={100} aria-invalid={error.startsWith('Enter the contact person')} value={form.contactName} onChange={(event) => updateForm('contactName', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              {error.startsWith('Enter the contact person') && <span className="op-field-error" role="alert">{error}</span>}
            </label>
            <label className="block text-sm font-medium"><span className="op-field-label"><Phone size={17} /><HomeText>Primary Mobile Number *</HomeText></span>
              <input type="tel" inputMode="tel" autoComplete="tel" aria-invalid={error.startsWith('Enter a valid Indian mobile')} value={form.primaryMobile} onChange={(event) => {
                const value = event.target.value;
                updateForm('primaryMobile', value);
                if (sameWhatsappAsMobile) updateForm('whatsappContact', value);
              }} placeholder="+91 98765 43210" className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              {error.startsWith('Enter a valid Indian mobile') && <span className="op-field-error" role="alert">{error}</span>}
            </label>
            {isApprovedProperty && <>
              <label className="block text-sm font-medium">WhatsApp number <span className="font-normal text-[#64748B]">(optional)</span>
                <input type="tel" inputMode="tel" value={form.whatsappContact} disabled={sameWhatsappAsMobile} onChange={(event) => updateForm('whatsappContact', event.target.value)} placeholder="+91 98765 43210" className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 disabled:bg-slate-50 dark:border-[#4B5563] dark:disabled:bg-slate-900" />
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={sameWhatsappAsMobile} onChange={(event) => {
                  const checked = event.target.checked;
                  setSameWhatsappAsMobile(checked);
                  if (checked) updateForm('whatsappContact', form.primaryMobile);
                }} />
                Same as mobile number
              </label>
              <label className="block text-sm font-medium">Property Description
                <textarea maxLength={2000} rows={4} value={form.description} onChange={(event) => updateForm('description', event.target.value)} className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-transparent p-3 dark:border-[#4B5563]" />
                <span className="mt-1 block text-right text-xs text-[#64748B]">{form.description.length}/2000</span>
              </label>
            </>}
            {isApprovedProperty && <details className="rounded-xl border border-[#E2E8F0] p-4 dark:border-[#374151]">
              <summary className="cursor-pointer text-sm font-semibold">Advanced property information</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Accommodation type
                  <select value={form.accommodationType} onChange={(event) => updateForm('accommodationType', event.target.value as PropertyDraftData['accommodation_type'])} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]"><option value="PG">PG</option><option value="HOSTEL">Hostel</option><option value="CO_LIVING">Co-living</option></select>
                </label>
                <label className="text-sm font-medium">Managed by
                  <select value={form.managedBy} onChange={(event) => updateForm('managedBy', event.target.value as PropertyDraftData['managed_by'])} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]"><option value="OWNER">Owner</option><option value="MANAGER">Manager</option></select>
                </label>
                <label className="text-sm font-medium">Established year
                  <input type="number" min={1900} max={2100} value={form.establishedYear ?? ''} onChange={(event) => updateForm('establishedYear', event.target.value ? Number(event.target.value) : null)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
                </label>
                <label className="text-sm font-medium">Alternate contact
                  <input type="tel" value={form.alternateMobile} onChange={(event) => updateForm('alternateMobile', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
                </label>
                <label className="text-sm font-medium">Preferred contact hours
                  <input value={form.preferredContactHours} onChange={(event) => updateForm('preferredContactHours', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
                </label>
                <label className="text-sm font-medium">Property visiting hours
                  <input value={form.propertyVisitingHours} onChange={(event) => updateForm('propertyVisitingHours', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
                </label>
              </div>
            </details>}
          </HomeSection>
        )}

        {step === 2 && (
          <HomeSection className="op-form-panel space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#374151] dark:bg-[#111827]">
            <div>
              <h2 className="text-lg font-semibold"><HomeText>Property Location</HomeText></h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">Set the exact location of your PG so tenants can find it easily.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={captureCurrentLocation} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white"><Crosshair className="h-4 w-4" />Use Current Property Location</button>
              {gpsMessage && <span role="status" className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{gpsMessage}</span>}
            </div>
            <PropertyMap
              observeResize={!isApprovedProperty}
              latitude={form.latitude}
              longitude={form.longitude}
              onPick={selectManualPoint}
            />
            <p className="text-xs text-[#64748B]">
              {form.source === 'GPS'
                ? `GPS captured ${form.capturedAt ? new Date(form.capturedAt).toLocaleString() : ''}${form.accuracy == null ? ' - accuracy unavailable' : ` - accuracy +/-${Math.round(form.accuracy)} m`}`
                : form.source === 'MANUAL'
                  ? 'Location was selected manually on the map.'
                  : 'No coordinates have been selected.'}
            </p>
            <div className="op-address-grid grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium">Country
                <input readOnly value="India" className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-slate-50 px-3 dark:border-[#4B5563] dark:bg-[#1F2937]" />
              </label>
              <label className="block text-sm font-medium">State *
                <input maxLength={80} value={form.state} onChange={(event) => updateForm('state', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              </label>
              <label className="block text-sm font-medium">City *
                <input maxLength={80} value={form.city} onChange={(event) => updateForm('city', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              </label>
              <label className="block text-sm font-medium">Area / Locality *
                <input maxLength={120} value={form.locality} onChange={(event) => updateForm('locality', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              </label>
              <label className="block text-sm font-medium sm:col-span-2">Complete Address *
                <textarea maxLength={500} rows={3} value={form.address} onChange={(event) => updateForm('address', event.target.value)} className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-transparent p-3 dark:border-[#4B5563]" />
              </label>
              {isApprovedProperty && <label className="block text-sm font-medium">Building / Door Number
                <input maxLength={120} value={form.buildingDoorNumber} onChange={(event) => updateForm('buildingDoorNumber', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              </label>}
              <label className="block text-sm font-medium">PIN Code *
                <input inputMode="numeric" maxLength={6} value={form.pinCode} onChange={(event) => updateForm('pinCode', event.target.value.replace(/\D/g, '').slice(0, 6))} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              </label>
              {isApprovedProperty && <label className="block text-sm font-medium">Landmark
                <input maxLength={160} value={form.landmark} onChange={(event) => updateForm('landmark', event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
              </label>}
              {isApprovedProperty && <label className="block text-sm font-medium sm:col-span-2">Main Road or Interior Road
                <select value={form.roadAccessType ?? ''} onChange={(event) => updateForm('roadAccessType', event.target.value ? event.target.value as 'MAIN_ROAD' | 'INTERIOR_ROAD' : null)} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]">
                  <option value="">Not specified</option>
                  <option value="MAIN_ROAD">Main road</option>
                  <option value="INTERIOR_ROAD">Interior road</option>
                </select>
              </label>}
            </div>
            <h3 className="op-coordinates-heading"><HomeText>Location Coordinates</HomeText></h3><div className="op-coordinates grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium">Latitude
                <input readOnly value={form.latitude ?? 'Select a pin on the map'} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-slate-50 px-3 dark:border-[#4B5563] dark:bg-[#1F2937]" />
              </label>
              <label className="block text-sm font-medium">Longitude
                <input readOnly value={form.longitude ?? 'Select a pin on the map'} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-slate-50 px-3 dark:border-[#4B5563] dark:bg-[#1F2937]" />
              </label>
            </div>
            {isApprovedProperty && <details className="rounded-xl border border-[#E2E8F0] p-4 dark:border-[#374151]">
              <summary className="cursor-pointer text-sm font-semibold">Nearby Facilities (optional)</summary>
              <p className="mt-2 text-xs text-[#64708B] dark:text-[#9CA3AF]">Choose the approximate distance for each facility. This is owner-provided information and may differ from exact map distance.</p>
              <div className="mt-4 space-y-4">
                {nearbyFacilityOptions.map((facility) => {
                  const selected = form.nearbyFacilities.find((item) => item.facilityCode === facility.facilityCode)?.distanceCode ?? 'NOT_SPECIFIED';
                  return (
                    <fieldset key={facility.facilityCode} className="rounded-lg border border-[#E2E8F0] p-3 dark:border-[#374151]">
                      <legend className="px-1 text-sm font-semibold">{facility.facilityName}</legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {NEARBY_FACILITY_DISTANCE_OPTIONS.map((option) => (
                          <label key={option.code} className="flex min-h-10 items-center gap-2 text-xs">
                            <input
                              type="radio"
                              name={`nearby-${facility.facilityCode}`}
                              checked={selected === option.code}
                              onChange={() => updateForm('nearbyFacilities', updateNearbyFacilityDistance(form.nearbyFacilities, facility.facilityCode, option.code))}
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            </details>}
          </HomeSection>
        )}

        {step === 3 && (
          <>
          <HomeSection className="op-form-panel space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#374151] dark:bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="font-semibold"><HomeText>Property Photographs</HomeText></h2><p className="op-muted">Show tenants what your PG looks like.</p><p className="text-sm text-[#64748B]">{editingExisting ? `${verifiedCount} verified` : `${photos.length} selected`} · {photoCapacityUsed} of 7 photo slots used</p></div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${(propertyId ? verifiedCount : photos.length) > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{(propertyId ? verifiedCount : photos.length) > 0 ? 'At least one photo ready' : 'At least 1 required to submit'}</span>
            </div>
            <p className="text-xs text-[#64748B]">Add 1–7 photographs. Suggested: exterior, bedroom, bathroom, dining area, kitchen, reception or common area. Do not upload tenant faces or personal documents.</p>
            {!isApprovedProperty && <AnimatedProgressBar value={photos.length} max={7} label="Selected property photographs" />}
            {!editingExisting && <p className="text-xs text-[#64748B]">Photographs stay on this device until you submit. Upload and verification start with submission.</p>}
            <div className={isApprovedProperty ? "grid grid-cols-3 gap-2" : "op-photo-grid grid grid-cols-2 gap-2"}>
              {[...photos].sort((a, b) => a.photo.sortOrder - b.photo.sortOrder).map((item, index) => (
                <article key={item.photo.id} className="overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-[#374151]">
                  {item.localUrl ? <img src={item.localUrl} alt={`Property photograph ${index + 1}`} className="h-40 w-full object-cover" loading="lazy" /> : <div className="grid h-40 place-items-center bg-slate-100 text-sm text-slate-500 dark:bg-slate-800">Preview unavailable</div>}
                  <div className="space-y-2 p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium">Photo {index + 1}{item.photo.isCover ? ' · Cover' : ''}</span>
                      <span>{item.state === 'VERIFIED'
                        ? 'Verified'
                        : item.state === 'PROCESSING'
                          ? 'Preparing image'
                          : item.state === 'UPLOADING'
                            ? `Uploading ${item.progress}%`
                            : item.state === 'CONFIRMING'
                              ? 'Verifying image'
                              : item.state === 'FAILED'
                                ? 'Upload failed'
                                : !propertyId ? 'Ready to upload on submission' : 'Queued'}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className={`h-full ${item.state === 'FAILED' ? 'bg-red-500' : 'bg-[#047857]'}`} style={{ width: `${item.state === 'VERIFIED' ? 100 : item.progress}%` }} /></div>
                    {item.error && <p className="text-xs text-red-600" role="alert">{item.error}</p>}
                    <div className="flex flex-wrap gap-2">
                      {(item.state === 'VERIFIED' || (!propertyId && Boolean(item.file))) && <>
                        <button type="button" disabled={saving} onClick={() => void chooseCover(item.photo.id)} className="text-xs font-semibold text-[#047857] disabled:opacity-50">Set cover</button>
                        <button type="button" disabled={saving} onClick={() => movePhoto(item.photo.id, -1)} aria-label="Move photo earlier" className="rounded border p-1 disabled:opacity-50"><ArrowUp className="h-3.5 w-3.5" /></button>
                        <button type="button" disabled={saving} onClick={() => movePhoto(item.photo.id, 1)} aria-label="Move photo later" className="rounded border p-1 disabled:opacity-50"><ArrowDown className="h-3.5 w-3.5" /></button>
                      </>}
                      {item.state === 'FAILED' && item.file && item.retryable !== false && <button type="button" disabled={saving} onClick={() => void retryPhoto(item)} className="text-xs font-semibold text-[#047857]">Retry upload</button>}
                      <button type="button" disabled={saving} onClick={() => { setReplaceTarget(item.photo.id); replaceInput.current?.click(); }} className="text-xs font-semibold text-[#047857]">Replace</button>
                      <button type="button" disabled={saving} onClick={() => void removePhoto(item)} aria-label="Remove photo" className="ml-auto text-red-600"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                </article>
              ))}
              {!isApprovedProperty && [
                ['Building Exterior', 'Entrance and building frontage', Building2],
                ['Interior & Common Area', 'Reception, corridor or lounge', Armchair],
                ['Sharing Room', 'Beds, layout and available space', BedDouble],
                ['Bathroom', 'Attached or common bathroom', ShowerHead],
                ['Dining Area', 'Mess or shared dining space', Utensils],
                ['Kitchen', 'Kitchen or self-cooking space', CookingPot],
                ['Other Facilities', 'Laundry, study space or parking', LayoutGrid],
              ].slice(photos.length).map(([title, description, Icon], index) => {
                const GuideIcon = Icon as typeof Building2;
                return <HomeSection key={String(title)} delay={index * 35} className="op-photo-guide">
                  <button type="button" disabled={saving || photoCapacityUsed >= 7} onClick={() => {
                    setPropertyCompressorMode('upload');
                    setPropertyCompressorOpen(true);
                  }}>
                    <GuideIcon size={24} /><strong><HomeText>{String(title)}</HomeText></strong><small>{String(description)}</small><Plus size={16} aria-hidden="true" />
                  </button>
                </HomeSection>;
              })}
            </div>
            <p className="op-muted">Suggestions only: any 1-7 PG photographs are welcome, including multiple rooms. No category is required.</p>
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDraggingPhotos(true);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget === event.target) setIsDraggingPhotos(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDraggingPhotos(false);
                void addPhotoFiles(event.dataTransfer.files);
              }}
              className={`rounded-xl border border-dashed p-4 transition-colors ${isDraggingPhotos ? 'border-[#047857] bg-emerald-50 dark:bg-emerald-950/30' : 'border-[#CBD5E1] dark:border-[#4B5563]'}`}
            >
              <p className="mb-3 text-xs text-[#64748B] dark:text-[#9CA3AF]">Drop photographs here, or choose images from your device.</p>
              <div className="op-photo-actions flex flex-wrap gap-2">
                <button type="button" onClick={startCamera} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50"><Camera className="h-4 w-4" />Take Photo</button>
                <button type="button" onClick={() => {
                  setPropertyCompressorMode('upload');
                  setPropertyCompressorOpen(true);
                }} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold disabled:opacity-50 dark:border-[#4B5563]"><Plus className="h-4 w-4" />Choose from Gallery</button>
                {failedRetryableCount > 0 && <button type="button" onClick={() => void retryAllPhotos()} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-amber-500 px-4 text-sm font-semibold text-amber-800 disabled:opacity-50 dark:text-amber-300"><RefreshCw className="h-4 w-4" />Retry failed ({failedRetryableCount})</button>}
                <input ref={cameraInput} hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => { void addPhotoFiles(event.target.files); event.target.value = ''; }} />
                <input ref={galleryInput} hidden type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(event) => { void addPhotoFiles(event.target.files); event.target.value = ''; }} />
              </div>
              {activeUploads.length > 0 && <div className="mt-3" role="status" aria-label="Overall photo upload progress">
                <div className="mb-1 flex justify-between text-xs text-[#64748B] dark:text-[#9CA3AF]"><span>{activeUploads.length} photo upload{activeUploads.length === 1 ? '' : 's'} in progress</span><span>{aggregateUploadProgress}%</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full bg-[#047857] transition-[width]" style={{ width: `${aggregateUploadProgress}%` }} /></div>
              </div>}
            </div>
            <input ref={replaceInput} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const target = photos.find((item) => item.photo.id === replaceTarget);
              void replacePhoto(target!, event.target.files?.[0]);
              event.target.value = '';
            }} />
          </HomeSection>
          {!editingExisting && <label className="flex gap-3 rounded-xl border border-[#E2E8F0] p-3 text-sm dark:border-[#374151]">
            <input type="checkbox" checked={declarationAccepted} onChange={(event) => setDeclarationAccepted(event.target.checked)} />
            <span>I confirm that the information is accurate and I am authorized to manage this property.</span>
          </label>}
          </>
        )}

        {propertyCompressorOpen && (
          <TenantPhotoCompressorModal
            mediaPurpose="property-photo"
            initialMode={propertyCompressorMode}
            onClose={() => setPropertyCompressorOpen(false)}
            onPhotoReceived={(file) => {
              setPropertyCompressorOpen(false);
              void addPhotoFiles([file]);
            }}
          />
        )}

        {cameraOpen && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="camera-dialog-title">
            <section className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-5 dark:bg-[#111827]">
              <header className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="camera-dialog-title" className="font-semibold">Take property photographs</h2>
                  <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">Allow camera access, frame the property and capture more than one photo before continuing.</p>
                </div>
                <button type="button" onClick={closeCamera} aria-label="Close camera" className="rounded-lg p-2"><X className="h-5 w-5" /></button>
              </header>
              <video ref={videoRef} autoPlay playsInline muted className="max-h-[55vh] w-full rounded-xl bg-black object-contain" />
              {cameraLoading && <p role="status" className="text-sm text-[#64748B]">Starting camera…</p>}
              {cameraError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{cameraError}</p>}
              {cameraCaptures.length > 0 && (
                <div className="flex gap-2 overflow-x-auto">
                  {cameraCaptures.map((capture, index) => (
                    <figure key={capture.url} className="relative shrink-0">
                      <img src={capture.url} alt={`Camera capture ${index + 1}`} className="h-20 w-28 rounded-lg object-cover" />
                      <button type="button" onClick={() => removeCameraCapture(index)} aria-label={`Remove camera capture ${index + 1}`} className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white"><X className="h-3.5 w-3.5" /></button>
                    </figure>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {cameraError && <button type="button" onClick={() => { closeCamera(); cameraInput.current?.click(); }} className="min-h-11 rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold dark:border-[#4B5563]">Use device camera</button>}
                <button type="button" onClick={closeCamera} className="min-h-11 rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold dark:border-[#4B5563]">Cancel</button>
                <button type="button" onClick={() => void captureCameraPhoto()} disabled={cameraLoading || Boolean(cameraError) || !cameraStreamRef.current} className="min-h-11 rounded-lg border border-[#047857] px-4 text-sm font-semibold text-[#047857] disabled:opacity-50">Capture photo</button>
                <button type="button" onClick={() => void addCameraCaptures()} disabled={!cameraCaptures.length || saving} className="min-h-11 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50">Done ({cameraCaptures.length})</button>
              </div>
            </section>
          </div>
        )}

        {overflowFiles.length > 0 && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="overflow-dialog-title">
            <section className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-5 dark:bg-[#111827]">
              <header className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="overflow-dialog-title" className="font-semibold">Choose which photographs to add</h2>
                  <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">Only {Math.max(0, 7 - photoCapacityUsed)} slot(s) remain. Select up to that many; the rest will not be uploaded.</p>
                </div>
                <button type="button" onClick={() => { setOverflowFiles([]); setOverflowSelection([]); }} aria-label="Close photo selection" className="rounded-lg p-2"><X className="h-5 w-5" /></button>
              </header>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {overflowFiles.map((file, index) => {
                  const checked = overflowSelection.includes(index);
                  return (
                    <label key={`${file.name}-${index}`} className="flex min-h-11 items-center gap-3 rounded-lg border border-[#E2E8F0] px-3 text-sm dark:border-[#374151]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => {
                          setOverflowSelection((current) => {
                            if (!event.target.checked) return current.filter((selected) => selected !== index);
                            if (current.length >= Math.max(0, 7 - photoCapacityUsed)) return current;
                            return [...current, index];
                          });
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      <span className="shrink-0 text-xs text-[#64748B]">{Math.max(1, Math.round(file.size / 1024))} KB</span>
                      {checked && <Check className="h-4 w-4 text-[#047857]" />}
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => { setOverflowFiles([]); setOverflowSelection([]); }} className="min-h-11 rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold dark:border-[#4B5563]">Cancel</button>
                <button
                  type="button"
                  disabled={!overflowSelection.length || saving}
                  onClick={() => {
                    const selectedFiles = overflowSelection.map((index) => overflowFiles[index]).filter((file): file is File => Boolean(file));
                    setOverflowFiles([]);
                    setOverflowSelection([]);
                    void uploadPhotoFiles(selectedFiles);
                  }}
                  className="min-h-11 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50"
                >Add selected ({overflowSelection.length})</button>
              </div>
            </section>
          </div>
        )}

        </div>
        {step === 4 && (
          <div className="op-facility-editor">
            {isFacilityEditor && (
              <div className="op-facility-tabs" role="tablist" aria-label="Facility editor sections">
                <button type="button" role="tab" aria-selected={facilityEditorTab === 'facilities'}
                  onClick={() => setFacilityEditorTab('facilities')}>
                  <LayoutGrid size={17} aria-hidden="true" /><span><HomeText>Facilities</HomeText></span>
                </button>
                <button type="button" role="tab" aria-selected={facilityEditorTab === 'timings'}
                  onClick={() => setFacilityEditorTab('timings')}>
                  <Clock3 size={17} aria-hidden="true" /><span><HomeText>Service Timings</HomeText></span>
                </button>
              </div>
            )}

            {(!isFacilityEditor || facilityEditorTab === 'facilities') && (
              <div key="facilities" className="op-facility-tab-panel">
                <HomeSection className="op-facility-intro" delay={20}>
                  <span className="op-facility-intro-icon"><LayoutGrid size={20} aria-hidden="true" /></span>
                  <div className="min-w-0 flex-1">
                    <h2><HomeText>Facilities</HomeText></h2>
                    <p><HomeText>Choose the facilities available at your property.</HomeText></p>
                  </div>
                  <span className="op-facility-total" aria-live="polite">{form.amenityCodes.length} selected</span>
                </HomeSection>

                {amenitiesLoading ? (
                  <div className="op-facility-loading-grid" role="status" aria-label="Loading facility options">
                    {[0, 1, 2, 3, 4, 5].map((item) => <Skeleton key={item} className="h-[82px] rounded-xl" />)}
                  </div>
                ) : amenities.length === 0 ? (
                  <p className="op-facility-empty">Facility options are unavailable. Retry the page if this continues.</p>
                ) : (
                  <div className="op-facility-categories">
                    {AMENITY_CATEGORY_LABELS.map(({ category, label }, categoryIndex) => {
                      const categoryAmenities = amenities
                        .filter((amenity) => amenity.category === category && ESSENTIAL_AMENITY_CODE_SET.has(amenity.amenityCode))
                        .sort((left, right) => left.displayOrder - right.displayOrder);
                      const selectedCount = categoryAmenities.filter((amenity) => form.amenityCodes.includes(amenity.amenityCode)).length;
                      const isOpen = facilityCategoryOverrides[category] ?? (selectedCount > 0 || category === 'COMMON');
                      const CategoryIcon = FACILITY_CATEGORY_ICONS[category] ?? LayoutGrid;
                      const categoryTitle = label.split(' ').map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1)).join(' ').replace('And', '&');
                      if (categoryAmenities.length === 0) return null;
                      return (
                        <HomeSection key={category} className={`op-facility-category ${isOpen ? 'is-open' : ''}`} delay={40 + categoryIndex * 35}>
                          <button type="button" className="op-facility-category-header" aria-expanded={isOpen}
                            onClick={() => setFacilityCategoryOverrides((current) => ({ ...current, [category]: !isOpen }))}>
                            <CategoryIcon size={20} aria-hidden="true" />
                            <span className="op-facility-category-title"><HomeText>{categoryTitle}</HomeText></span>
                            <span className="op-facility-category-count" aria-live="polite">{selectedCount} selected</span>
                            <ChevronDown className={`op-facility-chevron ${isOpen ? 'is-open' : ''}`} size={18} aria-hidden="true" />
                          </button>
                          <div className={`op-facility-category-content ${isOpen ? 'is-open' : ''}`} aria-hidden={!isOpen} inert={!isOpen}>
                            <div>
                              <div className="op-facilities-grid">
                                {categoryAmenities.map((amenity, amenityIndex) => {
                                  const selected = form.amenityCodes.includes(amenity.amenityCode);
                                  const AmenityIcon = AMENITY_ICONS[amenity.iconName.toLocaleLowerCase()] ?? CategoryIcon;
                                  return (
                                    <article key={amenity.amenityCode} className={`op-facility-option ${selected ? 'is-selected' : ''}`}
                                      style={{ '--home-delay': `${(amenityIndex % 6) * 35}ms`, '--slide-x': amenityIndex % 2 ? '10px' : '-10px' } as React.CSSProperties}>
                                      <button type="button" aria-pressed={selected}
                                        aria-label={`${amenity.amenityName}${selected ? ', selected' : ', not selected'}`}
                                        onClick={() => {
                                          if (selected) {
                                            updateForm('amenityCodes', form.amenityCodes.filter((code) => code !== amenity.amenityCode));
                                            updateForm('amenitySettings', removeAmenitySettings(form.amenitySettings, amenity.amenityCode));
                                          } else {
                                            updateForm('amenityCodes', [...form.amenityCodes, amenity.amenityCode]);
                                          }
                                        }}>
                                        <AmenityIcon className="op-facility-option-icon" aria-hidden="true" />
                                        <span className="op-facility-option-name"><HomeText>{amenity.amenityName}</HomeText></span>
                                        <span className="op-facility-option-check" aria-hidden="true">{selected && <Check size={12} />}</span>
                                      </button>
                                      {selected && editingExisting && <details className="op-facility-advanced">
                                        <summary>Advanced Settings</summary>
                                        <AmenitySettingsFields
                                          amenityCode={amenity.amenityCode}
                                          settings={form.amenitySettings}
                                          onChange={(amenityCode, key, value) => updateForm(
                                            'amenitySettings',
                                            updateAmenitySetting(form.amenitySettings, amenityCode, key, value),
                                          )}
                                        />
                                      </details>}
                                    </article>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </HomeSection>
                      );
                    })}
                  </div>
                )}

                {form.amenityCodes.some((code) => !ESSENTIAL_AMENITY_CODE_SET.has(code)) && (
                  <HomeSection className="op-facility-category op-facility-retained" delay={320}>
                    <h3>Previously Configured Facilities <span>{form.amenityCodes.filter((code) => !ESSENTIAL_AMENITY_CODE_SET.has(code)).length} retained</span></h3>
                    <div className="op-facilities-grid">
                      {form.amenityCodes.filter((code) => !ESSENTIAL_AMENITY_CODE_SET.has(code)).map((code, index) => {
                        const option = amenities.find((amenity) => amenity.amenityCode === code);
                        const AmenityIcon = option
                          ? AMENITY_ICONS[option.iconName.toLocaleLowerCase()] ?? FACILITY_CATEGORY_ICONS[option.category] ?? Sparkles
                          : Sparkles;
                        return (
                          <article key={code} className="op-facility-option is-selected" style={{ '--home-delay': `${(index % 6) * 35}ms` } as React.CSSProperties}>
                            <button type="button" aria-pressed="true" aria-label={`${option?.amenityName ?? code}, selected`}
                              onClick={() => {
                                updateForm('amenityCodes', form.amenityCodes.filter((selectedCode) => selectedCode !== code));
                                updateForm('amenitySettings', removeAmenitySettings(form.amenitySettings, code));
                              }}>
                              <AmenityIcon className="op-facility-option-icon" aria-hidden="true" />
                              <span className="op-facility-option-name"><HomeText>{option?.amenityName ?? code}</HomeText></span>
                              <span className="op-facility-option-check" aria-hidden="true"><Check size={12} /></span>
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  </HomeSection>
                )}
              </div>
            )}

            {isFacilityEditor && facilityEditorTab === 'timings' && (
              <div key="timings" className="op-facility-tab-panel">
                <HomeSection className="op-facility-timing-info" delay={20}>
                  <span><Clock3 size={19} aria-hidden="true" /></span>
                  <div>
                    <h2><HomeText>Facility Service Timings</HomeText></h2>
                    <p><HomeText>Configure actual services only. An end time earlier than the start means the service continues overnight. Equal times are invalid; use 24 hours instead.</HomeText></p>
                  </div>
                </HomeSection>
                <ServiceTimingEditor options={SERVICE_TIMING_OPTIONS} timings={form.serviceTimings} onChange={updateServiceTiming} />
              </div>
            )}
          </div>
        )}

        {step === 5 && isApprovedProperty && (
          <div className={isRulesEditor ? 'op-rules-step-content' : `space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#374151] dark:bg-[#111827] ${isFoodModulePage ? 'op-food-settings-panel' : ''}`}>
            {isRulesEditor && <HomeSection className="op-rules-intro" delay={20}>
              <span className="op-rules-intro-icon"><ClipboardList size={20} aria-hidden="true" /></span>
              <div>
                <h2><HomeText>Food &amp; House Rules</HomeText></h2>
                <p><HomeText>Set house rules, access, stay policies and financial terms.</HomeText></p>
              </div>
            </HomeSection>}
            {focusedSection !== 'rules' && focusedSection !== 'facilities' && <>
              {!foodSettingsConfigured && isFoodModulePage && foodEditorTab === 'settings' && <FoodEmptyState onConfigure={() => setFoodSettingsConfigured(true)} />}
              {!foodSettingsConfigured && !isFoodModulePage && <div className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-sm dark:border-[#374151]">
                <p>Food and mess settings are not configured for this property.</p>
                <button type="button" onClick={() => setFoodSettingsConfigured(true)} className="mt-3 min-h-10 rounded-lg border border-[#047857] px-3 font-semibold text-[#047857]">Configure Food &amp; Mess</button>
              </div>}
              {!foodSettingsConfigured && isFoodModulePage && foodEditorTab !== 'settings' && <div className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-sm dark:border-[#374151]">Configure Food &amp; Mess in Settings before adding meal timings or a menu.</div>}
              {foodSettingsConfigured && <section className="space-y-3">
              {isFoodModulePage ? <FoodSectionHeading tab={foodEditorTab} /> : <h2 className="font-semibold">Food facilities and weekly menu</h2>}
              {(!isFoodModulePage || foodEditorTab === 'settings') && <button type="button" onClick={() => isFoodModulePage ? setConfirmClearFood(true) : setFoodSettingsConfigured(false)} className="owner-food-clear min-h-9 rounded-lg border px-3 text-xs font-semibold">Clear food settings</button>}
              {!form.food.food_available && isFoodModulePage && foodEditorTab !== 'settings' && foodEditorTab !== 'facilities' && (
                <p className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-sm text-[#64748B] dark:border-[#374151]">
                  Food is currently unavailable. Enable food in Settings before configuring timings or the menu.
                </p>
              )}
              {(!isFoodModulePage || foodEditorTab === 'settings') && <fieldset className="owner-food-availability-field">
                <legend>{isFoodModulePage ? <FoodCardTitle kind="availability" title="Is food available at this PG?" /> : "Is food available at this PG?"}</legend>
                <FoodOptionGroup name="food-availability" value={form.food.food_available ? 'yes' : 'no'} options={[
                  { value: 'yes', label: 'Yes' },
                  { value: 'no', label: 'No' },
                ]} onChange={(value) => {
                  const enabled = value === 'yes';
                  updateForm('food', {
                    ...form.food,
                    food_available: enabled,
                    ...(enabled ? {} : {
                      vegetarian_available: false,
                      non_vegetarian_available: false,
                      eggs_available: false,
                      jain_available: false,
                      breakfast_available: false,
                      lunch_available: false,
                      evening_snacks_available: false,
                      dinner_available: false,
                      food_carriage_available: false,
                      self_cooking_available: false,
                      packed_breakfast: false,
                      packed_lunch: false,
                      special_dietary_requests: false,
                      sunday_food_available: false,
                      public_holiday_food_available: false,
                      food_charge_mode: 'NOT_APPLICABLE',
                      menu_configuration_mode: 'NOT_CONFIGURED',
                      default_meal_timings: {},
                    }),
                  });
                  if (!enabled) updateForm('foodMenu', []);
                }} />
              </fieldset>}
              {form.food.food_available && <>
                {(!isFoodModulePage || foodEditorTab === 'settings') && <div className="owner-food-details-grid grid gap-3 sm:grid-cols-2">
                  <fieldset className="owner-food-option-fieldset">
                    <legend>{isFoodModulePage ? <FoodCardTitle kind="type" title="Food Type" /> : "Food Type"}</legend>
                    <FoodOptionGroup name="food-type" value={form.food.food_type} options={[
                      { value: 'VEGETARIAN', label: 'Vegetarian' },
                      { value: 'NON_VEGETARIAN', label: 'Non-vegetarian' },
                      { value: 'BOTH', label: 'Both' },
                    ]} onChange={(value) => updateForm('food', { ...form.food, food_type: value as PropertyDraftData['food']['food_type'] })} />
                  </fieldset>
                  <fieldset className="owner-food-option-fieldset">
                    <legend>{isFoodModulePage ? <FoodCardTitle kind="preparation" title="Food Preparation" /> : "Food Preparation"}</legend>
                    <FoodOptionGroup name="food-preparation" value={form.food.preparation_type} options={[
                      { value: 'IN_HOUSE', label: 'In-house kitchen' },
                      { value: 'EXTERNAL_CATERING', label: 'External catering' },
                    ]} onChange={(value) => updateForm('food', { ...form.food, preparation_type: value as PropertyDraftData['food']['preparation_type'] })} />
                  </fieldset>
                  <fieldset className="owner-food-option-fieldset">
                    <legend>{isFoodModulePage ? <FoodCardTitle kind="serving" title="Serving Method" /> : "Serving Method"}</legend>
                    <FoodOptionGroup name="food-serving-method" value={form.food.serving_method} options={[
                      { value: 'BUFFET', label: 'Buffet' },
                      { value: 'FIXED_PORTIONS', label: 'Fixed Portions' },
                      { value: 'BOTH', label: 'Both' },
                    ]} onChange={(value) => updateForm('food', { ...form.food, serving_method: value as PropertyDraftData['food']['serving_method'] })} />
                  </fieldset>
                  <fieldset className="owner-food-option-fieldset">
                    <legend>{isFoodModulePage ? <FoodCardTitle kind="additional" title="Additional Servings" /> : "Additional Servings"}</legend>
                    <FoodOptionGroup name="food-additional-servings" value={form.food.additional_servings} options={[
                      { value: 'AVAILABLE', label: 'Available' },
                      { value: 'LIMITED', label: 'Limited' },
                      { value: 'UNAVAILABLE', label: 'Unavailable' },
                    ]} onChange={(value) => updateForm('food', { ...form.food, additional_servings: value as PropertyDraftData['food']['additional_servings'] })} />
                  </fieldset>
                </div>}
                {isFoodModulePage && foodEditorTab === 'facilities' && <div className="food-reference-facilities">
                  {([
                    ['Packed Meals', [['packed_breakfast', 'Packed breakfast available'], ['packed_lunch', 'Packed lunch available']]],
                    ['Special Facilities', [['special_dietary_requests', 'Special dietary requests'], ['sunday_food_available', 'Sunday food available'], ['public_holiday_food_available', 'Public holiday food available']]],
                    ['Dietary Options', [['vegetarian_available', 'Vegetarian'], ['non_vegetarian_available', 'Non-vegetarian'], ['eggs_available', 'Eggs'], ['jain_available', 'Jain meals']]],
                    ['Meal Facilities', [['breakfast_available', 'Breakfast'], ['lunch_available', 'Lunch'], ['evening_snacks_available', 'Evening snacks'], ['dinner_available', 'Dinner']]],
                    ['Additional Facilities', [['food_carriage_available', 'Food carriage'], ['self_cooking_available', 'Self-cooking']]],
                  ] as const).map(([title, fields]) => <fieldset key={title} className="food-reference-facility-card"><legend><FoodCardTitle kind="facilities" title={title} /></legend><div>{fields.map(([key, label]) => <label key={key}><input type="checkbox" checked={form.food[key]} onChange={(event) => updateForm('food', { ...form.food, [key]: event.target.checked })} /><span>{label}</span></label>)}</div></fieldset>)}
                </div>}
                {!isFoodModulePage && <div className="owner-food-facility-grid grid gap-2 sm:grid-cols-2">
                  {([
                    ['packed_breakfast', 'Packed breakfast available'],
                    ['packed_lunch', 'Packed lunch available'],
                    ['special_dietary_requests', 'Special dietary requests'],
                    ['sunday_food_available', 'Sunday food available'],
                    ['public_holiday_food_available', 'Public holiday food available'],
                  ] as const).map(([key, label]) => (
                    <React.Fragment key={key}>{isFoodModulePage && <FoodFacilityHeading field={key} />}<label className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm"><input type="checkbox" checked={form.food[key]} onChange={(event) => updateForm('food', { ...form.food, [key]: event.target.checked })} />{label}</label></React.Fragment>
                  ))}
                </div>}
                {!isFoodModulePage && <div className="owner-food-facility-grid grid gap-2 sm:grid-cols-2">
                  {([
                    ['vegetarian_available', 'Vegetarian'],
                    ['non_vegetarian_available', 'Non-vegetarian'],
                    ['eggs_available', 'Eggs'],
                    ['jain_available', 'Jain meals'],
                    ['breakfast_available', 'Breakfast'],
                    ['lunch_available', 'Lunch'],
                    ['evening_snacks_available', 'Evening snacks'],
                    ['dinner_available', 'Dinner'],
                    ['food_carriage_available', 'Food carriage'],
                    ['self_cooking_available', 'Self-cooking'],
                  ] as const).map(([key, label]) => (
                    <React.Fragment key={key}>{isFoodModulePage && <FoodFacilityHeading field={key} />}<label className="flex min-h-11 items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 text-sm dark:border-[#374151]">
                      <input type="checkbox" checked={form.food[key]} onChange={(event) => updateForm('food', { ...form.food, [key]: event.target.checked })} />
                      {label}
                    </label></React.Fragment>
                  ))}
                </div>}
                {(!isFoodModulePage || foodEditorTab === 'timings') && <section className="owner-food-timing-section rounded-xl border border-[#E2E8F0] p-4 dark:border-[#374151]">
                  {!isFoodModulePage && <h3 className="text-sm font-semibold">Meal timings</h3>}
                  <div className="food-reference-mode-card mt-3 block text-sm font-medium">{isFoodModulePage ? <FoodCardTitle kind="timings" title="Timing mode" /> : "Timing mode"}
                    {isFoodModulePage ? (<div className="owner-food-mode-options" role="radiogroup" aria-label="Timing mode">{[["SAME_DAILY", "Same timings every day"], ["WEEKDAY_WEEKEND", "Separate weekday and weekend timings"], ["CUSTOM", "Custom day-specific overrides"]].map(([value, label]) => <label key={value}><input type="radio" name="meal_timing_mode" value={value} checked={form.food.meal_timing_mode === value} onChange={(event) => updateForm('food', { ...form.food, meal_timing_mode: event.target.value as PropertyDraftData['food']['meal_timing_mode'] })} /><span>{label}</span></label>)}</div>) : (<select aria-label="Timing mode" value={form.food.meal_timing_mode} onChange={(event) => updateForm('food', { ...form.food, meal_timing_mode: event.target.value as PropertyDraftData['food']['meal_timing_mode'] })} className="mt-1.5 h-11 w-full rounded-lg border bg-white px-3 dark:bg-[#1F2937]">
                      <option value="SAME_DAILY">Same timings every day</option><option value="WEEKDAY_WEEKEND">Separate weekday and weekend timings</option><option value="CUSTOM">Custom day-specific overrides</option>
                    </select>)}
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {MEAL_TYPES.map((meal) => {
                      const timing = form.food.default_meal_timings[meal] ?? { start: '', end: '' };
                      return <div key={meal} className="owner-food-timing-card min-w-0 rounded-lg border p-3">
                        <p className="owner-food-meal-heading text-sm font-semibold">{isFoodModulePage && <FoodMealIcon meal={meal} />}{isFoodModulePage ? meal.charAt(0) + meal.slice(1).toLowerCase() : meal}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <label className="text-xs">Start<input type="time" value={timing.start} onChange={(event) => updateForm('food', { ...form.food, default_meal_timings: { ...form.food.default_meal_timings, [meal]: { ...timing, start: event.target.value } } })} className="mt-1 h-10 w-full rounded border px-2" /></label>
                          <label className="text-xs">End<input type="time" value={timing.end} onChange={(event) => updateForm('food', { ...form.food, default_meal_timings: { ...form.food.default_meal_timings, [meal]: { ...timing, end: event.target.value } } })} className="mt-1 h-10 w-full rounded border px-2" /></label>
                        </div>
                      </div>;
                    })}
                  </div>
                </section>}
                {(!isFoodModulePage || foodEditorTab === 'settings') && <fieldset className="owner-food-charge-section">
                  <legend>{isFoodModulePage ? <FoodCardTitle kind="charges" title="Food Charges" /> : "Food Charges"}</legend>
                  <FoodOptionGroup name="food-charge-mode" value={form.food.food_charge_mode} options={[
                    { value: 'INCLUDED', label: 'Included in rent' },
                    { value: 'SEPARATE', label: 'Charged separately' },
                    { value: 'NOT_APPLICABLE', label: 'No food charge' },
                  ]} onChange={(value) => updateForm('food', { ...form.food, food_charge_mode: value as PropertyDraftData['food']['food_charge_mode'] })} />
                </fieldset>}

                {(!isFoodModulePage || foodEditorTab === 'menu') && <div className="owner-food-menu-configuration">
                  <div className="owner-food-menu-mode text-sm font-medium">{!isFoodModulePage && "Weekly menu setup"}
                    {isFoodModulePage ? (<div className="owner-food-mode-options" role="radiogroup" aria-label="Weekly menu setup">{[["NOT_CONFIGURED", "Menu not configured"], ["SAME_DAILY", "Same menu every day"], ["WEEKDAY_WEEKEND", "Weekday / weekend menu"], ["CUSTOM_SEVEN_DAY", "Custom seven-day menu"]].map(([value, label]) => <label key={value}><input type="radio" name="menu_configuration_mode" value={value} checked={form.food.menu_configuration_mode === value} onChange={(event) => {
                      const mode = event.target.value as PropertyDraftData['food']['menu_configuration_mode'];
                      updateForm('food', { ...form.food, menu_configuration_mode: mode });
                      updateForm('foodMenu', normalizeMenu(form.foodMenu, mode));
                    }} /><span>{label}</span></label>)}</div>) : (<select aria-label="Weekly menu setup" value={form.food.menu_configuration_mode} onChange={(event) => {
                      const mode = event.target.value as PropertyDraftData['food']['menu_configuration_mode'];
                      updateForm('food', { ...form.food, menu_configuration_mode: mode });
                      updateForm('foodMenu', normalizeMenu(form.foodMenu, mode));
                    }} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]">
                      <option value="NOT_CONFIGURED">Menu not configured</option>
                      <option value="SAME_DAILY">Same menu every day</option>
                      <option value="WEEKDAY_WEEKEND">Weekday / weekend menu</option>
                      <option value="CUSTOM_SEVEN_DAY">Custom seven-day menu</option>
                    </select>)}
                  </div>
                {form.food.menu_configuration_mode !== 'NOT_CONFIGURED' && (
                  <div className="space-y-3">
                    <MenuCopyControls menu={form.foodMenu} onChange={(foodMenu) => {
                      setForm((current) => ({ ...current, foodMenu, food: { ...current.food, menu_configuration_mode: 'CUSTOM_SEVEN_DAY' } }));
                    }} />
                    <p className="text-xs text-[#64748B]">Set availability and dishes for each day and meal. Leave a meal unavailable when it is not served.</p>
                    <div className="owner-food-day-strip owner-food-editor-day-strip" role="tablist" aria-label="Menu day">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day, index) => <button key={day} ref={menuDay === index + 1 ? selectedMenuDayRef : undefined} role="tab" aria-selected={menuDay === index + 1} type="button" onClick={() => setMenuDay(index + 1)}>{day}</button>)}</div>
                    <div className={isFoodModulePage ? 'food-reference-day-card' : 'contents'}>
                    {isFoodModulePage && <h3><CalendarDays size={20} />{['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][menuDay - 1]}</h3>}
                    {createDefaultFoodMenu(form.foodMenu).filter((entry) => entry.dayOfWeek === menuDay).map((entry) => (
                      <FoodMealEditorFrame enhanced={isFoodModulePage} entry={entry} key={`${entry.dayOfWeek}-${entry.mealType}`} className={`owner-food-menu-entry owner-food-menu-entry-${entry.mealType.toLowerCase()} grid min-w-0 gap-2 rounded-xl border border-[#E2E8F0] p-3 sm:grid-cols-2 dark:border-[#374151]`}>
                        <legend className="px-1 text-xs font-semibold">{isFoodModulePage && <FoodMealIcon meal={entry.mealType} />}{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][entry.dayOfWeek - 1]} · {entry.mealType.replace('_', ' ')}</legend>
                        <label className="flex min-h-10 items-center gap-2 text-sm sm:col-span-2">
                          <input type="checkbox" checked={entry.isAvailable} onChange={(event) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { isAvailable: event.target.checked, dishes: event.target.checked ? entry.dishes : [] }))} />
                          Meal available
                        </label>
                        {entry.isAvailable && <>
                          <label className="text-xs font-medium">Dietary classification
                            <select value={entry.dietaryType} onChange={(event) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { dietaryType: event.target.value as PropertyFoodMenuEntry['dietaryType'] }))} className="mt-1 h-10 w-full rounded-lg border bg-transparent px-3">
                              {['NOT_SPECIFIED', 'VEGETARIAN', 'NON_VEGETARIAN', 'EGG', 'JAIN', 'MIXED'].map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
                            </select>
                          </label>
                          <label className="text-xs font-medium">Description (optional)
                            <input maxLength={500} value={entry.description ?? ''} onChange={(event) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { description: event.target.value || null }))} className="mt-1 h-10 w-full rounded-lg border bg-transparent px-3" />
                          </label>
                          <MenuDishEditor dishes={entry.dishes} onChange={(dishes) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { dishes }))} />
                          {isFoodModulePage ? (
                            <>
                              <label className="text-xs font-medium">Start time
                                <input type="text" readOnly value={form.food.default_meal_timings[entry.mealType]?.start || 'Not set'} className="mt-1 h-10 w-full cursor-default rounded-lg border border-[#D1D5DB] bg-transparent px-3 text-sm dark:border-[#4B5563]" />
                              </label>
                              <label className="text-xs font-medium">End time
                                <input type="text" readOnly value={form.food.default_meal_timings[entry.mealType]?.end || 'Not set'} className="mt-1 h-10 w-full cursor-default rounded-lg border border-[#D1D5DB] bg-transparent px-3 text-sm dark:border-[#4B5563]" />
                              </label>
                            </>
                          ) : (
                            <>
                              <label className="text-xs font-medium">Start time
                                <input type="time" value={entry.startTime ?? ''} onChange={(event) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { startTime: event.target.value || null }))} className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 text-sm dark:border-[#4B5563]" />
                              </label>
                              <label className="text-xs font-medium">End time
                                <input type="time" value={entry.endTime ?? ''} onChange={(event) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { endTime: event.target.value || null }))} className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 text-sm dark:border-[#4B5563]" />
                              </label>
                            </>
                          )}
                          <label className="food-reference-special-meal">
                            <input className="food-reference-special-meal-checkbox" type="checkbox" checked={entry.isSpecial} onChange={(event) => updateForm('foodMenu', updateFoodMenuEntry(form.foodMenu, entry, form.food.menu_configuration_mode, { isSpecial: event.target.checked }))} />
                            <span>Mark as a special meal</span>
                          </label>
                        </>}
                      </FoodMealEditorFrame>
                    ))}
                    </div>
                  </div>
                )}
                </div>}
              </>}
              </section>}
            </>}



            {isRulesEditor && (
              <div className="op-rules-editor-sections">
                <HomeSection className="op-rules-card" delay={55}>
                  <section>
                    <div className="op-rules-section-heading">
                      <button type="button" className="op-rules-section-toggle" aria-expanded={rulesAccessExpanded}
                        aria-controls="op-rules-access-panel" onClick={() => setRulesAccessExpanded((open) => !open)}>
                        <House size={19} aria-hidden="true" />
                        <span><HomeText>House Rules and Access</HomeText></span>
                        <ChevronDown className={rulesAccessExpanded ? 'is-open' : ''} size={19} aria-hidden="true" />
                      </button>
                      {rulesSettingsConfigured && <button type="button" className="op-rules-clear" onClick={() => setRulesSettingsConfigured(false)}>
                        <Trash2 size={15} aria-hidden="true" /><HomeText>Clear PG rules</HomeText>
                      </button>}
                    </div>
                    <div id="op-rules-access-panel" className={`op-rules-collapse ${rulesAccessExpanded ? 'is-open' : ''}`}
                      aria-hidden={!rulesAccessExpanded} inert={!rulesAccessExpanded}>
                      <div>
                        {!rulesSettingsConfigured ? (
                          <div className="op-rules-configure">
                            <p><HomeText>Property rules are not configured for this property.</HomeText></p>
                            <button type="button" onClick={() => setRulesSettingsConfigured(true)}><HomeText>Configure PG Rules</HomeText></button>
                          </div>
                        ) : (
                          <div className="op-rules-card-body">
                            <div className="op-rules-access-toggle-card">
                              <RulesToggleRow icon={Clock3} label="Residents have 24-hour access" enabled={form.rules.fullDayAccess}
                                onChange={(enabled) => updateForm('rules', {
                                  ...form.rules,
                                  fullDayAccess: enabled,
                                  entryTime: enabled ? null : form.rules.entryTime ?? '07:00',
                                  exitTime: enabled ? null : form.rules.exitTime ?? '22:00',
                                })} />
                            </div>
                            <div className={`op-rules-timing-collapse ${form.rules.fullDayAccess ? '' : 'is-open'}`}
                              aria-hidden={form.rules.fullDayAccess} inert={form.rules.fullDayAccess}>
                              <div>
                                <div className="op-rules-two-fields">
                                  <label className="op-rules-field">
                                    <span><Clock3 size={15} aria-hidden="true" /><HomeText>Entry time</HomeText></span>
                                    <input type="time" value={form.rules.entryTime ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, entryTime: event.target.value || null })} />
                                  </label>
                                  <label className="op-rules-field">
                                    <span><Clock3 size={15} aria-hidden="true" /><HomeText>Exit time</HomeText></span>
                                    <input type="time" value={form.rules.exitTime ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, exitTime: event.target.value || null })} />
                                  </label>
                                </div>
                              </div>
                            </div>

                            <div className="op-rules-field-grid">
                              <label className="op-rules-field-card">
                                <span><Users size={17} aria-hidden="true" /><HomeText>Visitors</HomeText></span>
                                <select value={form.rules.visitorPolicy} onChange={(event) => updateForm('rules', { ...form.rules, visitorPolicy: event.target.value as PropertyRules['visitorPolicy'] })}>
                                  <option value="NOT_ALLOWED">Not allowed</option>
                                  <option value="COMMON_AREAS_ONLY">Common areas only</option>
                                  <option value="ALLOWED_WITH_HOURS">Allowed during set hours</option>
                                  <option value="ALLOWED">Allowed</option>
                                </select>
                              </label>
                              <label className="op-rules-field-card">
                                <span><BedDouble size={17} aria-hidden="true" /><HomeText>Overnight guests</HomeText></span>
                                <select value={form.rules.overnightGuestPolicy} onChange={(event) => updateForm('rules', { ...form.rules, overnightGuestPolicy: event.target.value as PropertyRules['overnightGuestPolicy'] })}>
                                  <option value="NOT_ALLOWED">Not allowed</option>
                                  <option value="PRIOR_APPROVAL">Prior approval required</option>
                                  <option value="ALLOWED">Allowed</option>
                                </select>
                              </label>
                              <label className="op-rules-field-card">
                                <span><Utensils size={17} aria-hidden="true" /><HomeText>Outside food</HomeText></span>
                                <select value={form.rules.outsideFoodPolicy} onChange={(event) => updateForm('rules', { ...form.rules, outsideFoodPolicy: event.target.value as PropertyRules['outsideFoodPolicy'] })}>
                                  <option value="ALLOWED">Allowed</option>
                                  <option value="NOT_ALLOWED">Not allowed</option>
                                  <option value="COMMON_AREAS_ONLY">Common areas only</option>
                                </select>
                              </label>
                              <label className="op-rules-field-card">
                                <span><CalendarDays size={17} aria-hidden="true" /><HomeText>Notice period (days)</HomeText></span>
                                <input type="number" min={0} max={180} value={form.rules.noticePeriodDays} onChange={(event) => updateForm('rules', { ...form.rules, noticePeriodDays: Number(event.target.value) })} />
                              </label>
                            </div>

                            <section className="op-rules-toggle-list" aria-label="Basic permissions">
                              {BASIC_RULE_TOGGLES.map((rule) => (
                                <RulesToggleRow key={rule.key} icon={rule.icon} label={rule.label} enabled={form.rules[rule.key] ?? false}
                                  onChange={(enabled) => updateRuleToggle(rule.key, enabled)} />
                              ))}
                            </section>

                            <section className="op-rules-quiet-card">
                              <h3><Moon size={18} aria-hidden="true" /><HomeText>Quiet hours</HomeText></h3>
                              <div className="op-rules-two-fields">
                                <label className="op-rules-field">
                                  <span><Clock3 size={15} aria-hidden="true" /><HomeText>Quiet hours start</HomeText></span>
                                  <input type="time" value={form.rules.quietHoursStart ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, quietHoursStart: event.target.value || null })} />
                                </label>
                                <label className="op-rules-field">
                                  <span><Clock3 size={15} aria-hidden="true" /><HomeText>Quiet hours end</HomeText></span>
                                  <input type="time" value={form.rules.quietHoursEnd ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, quietHoursEnd: event.target.value || null })} />
                                </label>
                              </div>
                            </section>
                          </div>
                        )}
                      </div>
                    </div>
                  </section>
                </HomeSection>

                {rulesSettingsConfigured && <>
                  <HomeSection className="op-rules-card" delay={120}>
                    <section>
                      <button type="button" className="op-rules-section-toggle op-rules-section-toggle-full"
                        aria-expanded={rulesPoliciesExpanded} aria-controls="op-rules-policies-panel"
                        onClick={() => setRulesPoliciesExpanded((open) => !open)}>
                        <ClipboardList size={19} aria-hidden="true" />
                        <span><HomeText>More Stay Policies &amp; Financial Terms</HomeText></span>
                        <ChevronDown className={rulesPoliciesExpanded ? 'is-open' : ''} size={19} aria-hidden="true" />
                      </button>
                      <div id="op-rules-policies-panel" className={`op-rules-collapse ${rulesPoliciesExpanded ? 'is-open' : ''}`}
                        aria-hidden={!rulesPoliciesExpanded} inert={!rulesPoliciesExpanded}>
                        <div>
                          <div className="op-rules-card-body">
                            <section className="op-rules-policy-group">
                              <h3><Moon size={17} aria-hidden="true" /><HomeText>Access and visitor policies</HomeText></h3>
                              <label className="op-rules-field-card">
                                <span><Moon size={17} aria-hidden="true" /><HomeText>Late-night entry</HomeText></span>
                                <select value={form.rules.lateNightEntryPolicy ?? 'NOT_ALLOWED'} onChange={(event) => updateForm('rules', { ...form.rules, lateNightEntryPolicy: event.target.value as NonNullable<PropertyRules['lateNightEntryPolicy']> })}>
                                  <option value="NOT_ALLOWED">Not allowed</option>
                                  <option value="PRIOR_APPROVAL">Prior approval</option>
                                  <option value="ALLOWED">Allowed</option>
                                </select>
                              </label>
                              <div className="op-rules-toggle-list">
                                {STAY_RULE_TOGGLES.slice(0, 4).map((rule) => (
                                  <RulesToggleRow key={rule.key} icon={rule.icon} label={rule.label} enabled={form.rules[rule.key] ?? false}
                                    onChange={(enabled) => updateRuleToggle(rule.key, enabled)} />
                                ))}
                              </div>
                            </section>

                            <section className="op-rules-policy-group">
                              <h3><BedDouble size={17} aria-hidden="true" /><HomeText>Room and personal appliance policies</HomeText></h3>
                              <div className="op-rules-toggle-list">
                                {STAY_RULE_TOGGLES.slice(4).map((rule) => (
                                  <RulesToggleRow key={rule.key} icon={rule.icon} label={rule.label} enabled={form.rules[rule.key] ?? false}
                                    onChange={(enabled) => updateRuleToggle(rule.key, enabled)} />
                                ))}
                              </div>
                            </section>

                            <section className="op-rules-policy-group">
                              <h3><CalendarDays size={17} aria-hidden="true" /><HomeText>Stay duration and financial terms</HomeText></h3>
                              <div className="op-rules-two-fields">
                                <label className="op-rules-field">
                                  <span><CalendarDays size={15} aria-hidden="true" /><HomeText>Minimum stay</HomeText></span>
                                  <input type="number" min={0} value={form.rules.minimumStay ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, minimumStay: event.target.value ? Number(event.target.value) : null })} />
                                </label>
                                <label className="op-rules-field">
                                  <span><CalendarDays size={15} aria-hidden="true" /><HomeText>Minimum stay unit</HomeText></span>
                                  <select value={form.rules.minimumStayUnit ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, minimumStayUnit: event.target.value ? event.target.value as NonNullable<PropertyRules['minimumStayUnit']> : null })}>
                                    <option value="">Not specified</option>
                                    <option value="DAYS">Days</option>
                                    <option value="MONTHS">Months</option>
                                  </select>
                                </label>
                              </div>
                              <label className="op-rules-field">
                                <span><Wallet size={15} aria-hidden="true" /><HomeText>Rent due day</HomeText></span>
                                <input type="number" min={1} max={31} value={form.rules.rentDueDay ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, rentDueDay: event.target.value ? Number(event.target.value) : null })} />
                              </label>
                              <div className="op-rules-two-fields">
                                <label className="op-rules-field">
                                  <span><CalendarDays size={15} aria-hidden="true" /><HomeText>Grace period (days)</HomeText></span>
                                  <input type="number" min={0} value={form.rules.gracePeriodDays ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, gracePeriodDays: event.target.value ? Number(event.target.value) : null })} />
                                </label>
                                <label className="op-rules-field">
                                  <span><CalendarDays size={15} aria-hidden="true" /><HomeText>Deposit refund (days)</HomeText></span>
                                  <input type="number" min={0} value={form.rules.depositRefundPeriodDays ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, depositRefundPeriodDays: event.target.value ? Number(event.target.value) : null })} />
                                </label>
                              </div>
                            </section>

                            <section className="op-rules-policy-group">
                              <h3><Zap size={17} aria-hidden="true" /><HomeText>Utility and maintenance charges</HomeText></h3>
                              <div className="op-rules-charge-grid">
                                <RulesChargeField icon={Zap} label="Electricity charges" value={form.rules.electricityChargesMode ?? null}
                                  onChange={(value) => updateForm('rules', { ...form.rules, electricityChargesMode: value })} />
                                <RulesChargeField icon={Droplets} label="Water charges" value={form.rules.waterChargesMode ?? null}
                                  onChange={(value) => updateForm('rules', { ...form.rules, waterChargesMode: value })} />
                                <RulesChargeField icon={Wrench} label="Maintenance charges" value={form.rules.maintenanceChargesMode ?? null}
                                  onChange={(value) => updateForm('rules', { ...form.rules, maintenanceChargesMode: value })} />
                              </div>
                            </section>

                            <section className="op-rules-policy-group">
                              <h3><ClipboardList size={17} aria-hidden="true" /><HomeText>Additional stay policies</HomeText></h3>
                              <div className="op-rules-text-policy-grid">
                                {([
                                  ['commonAreaCleanlinessPolicy', 'Common-area cleanliness', Sparkles],
                                  ['wasteDisposalPolicy', 'Waste disposal', Trash2],
                                  ['earlyCheckoutPolicy', 'Early checkout', DoorOpen],
                                  ['rentRefundPolicy', 'Rent refund', Wallet],
                                  ['roomTransferPolicy', 'Room transfer', ArrowLeftRight],
                                ] as const).map(([key, label, Icon]) => (
                                  <label key={key} className="op-rules-field-card">
                                    <span><Icon size={17} aria-hidden="true" /><HomeText>{label}</HomeText></span>
                                    <input value={form.rules[key] ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, [key]: event.target.value || null })} />
                                  </label>
                                ))}
                              </div>
                            </section>
                          </div>
                        </div>
                      </div>
                    </section>
                  </HomeSection>

                  <HomeSection className="op-rules-card op-rules-custom-card" delay={185}>
                    <section>
                      <div className="op-rules-custom-heading">
                        <h2><ClipboardList size={19} aria-hidden="true" /><HomeText>Custom Rules</HomeText></h2>
                        <button type="button" onClick={addCustomRule}>
                          <Plus size={16} aria-hidden="true" /><HomeText>Add Rule</HomeText>
                        </button>
                      </div>
                      <div className="op-rules-custom-body">
                        {form.rules.customRules.length === 0 && <p className="op-rules-empty"><HomeText>No custom rules added yet.</HomeText></p>}
                        <AnimatePresence initial={false}>
                          {form.rules.customRules.map((rule, index) => (
                          <motion.div key={customRuleKeys[index] ?? `rule-${propertyId ?? 'draft'}-${index}`}
                            className="op-rules-custom-rule" layout
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 12, filter: 'blur(6px)' }}
                            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8, height: 0 }}
                            transition={{ duration: prefersReducedMotion ? 0 : 0.24, delay: prefersReducedMotion ? 0 : index * 0.035, ease: 'easeOut' }}>
                            <fieldset>
                              <legend><HomeText>{`Rule ${index + 1}`}</HomeText></legend>
                              <input maxLength={100} value={rule.title}
                                onChange={(event) => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })}
                                placeholder="Rule title" />
                              <textarea maxLength={300} rows={2} value={rule.description}
                                onChange={(event) => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item) })}
                                placeholder="Rule description" />
                              <div className="op-rules-custom-actions">
                                <button type="button" aria-label={`Move Rule ${index + 1} up`} disabled={index === 0}
                                  onClick={() => moveCustomRule(index, -1)}>
                                  <ArrowUp size={16} aria-hidden="true" />
                                </button>
                                <button type="button" aria-label={`Move Rule ${index + 1} down`} disabled={index === form.rules.customRules.length - 1}
                                  onClick={() => moveCustomRule(index, 1)}>
                                  <ArrowDown size={16} aria-hidden="true" />
                                </button>
                                <button type="button" aria-label={`Remove Rule ${index + 1}`} className="is-remove"
                                  onClick={() => removeCustomRule(index)}>
                                  <Trash2 size={16} aria-hidden="true" />
                                </button>
                              </div>
                            </fieldset>
                          </motion.div>
                        ))}
                        </AnimatePresence>
                      </div>
                    </section>
                  </HomeSection>
                </>}
              </div>
            )}

            {!isRulesEditor && focusedSection !== 'food' && focusedSection !== 'facilities' && <>
              {!rulesSettingsConfigured && <div className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-sm dark:border-[#374151]">
                <p>Property rules are not configured for this property.</p>
                <button type="button" onClick={() => setRulesSettingsConfigured(true)} className="mt-3 min-h-10 rounded-lg border border-[#047857] px-3 font-semibold text-[#047857]">Configure PG Rules</button>
              </div>}
              {rulesSettingsConfigured && <section className="space-y-3 border-t border-[#E2E8F0] pt-4 dark:border-[#374151]">
              <h2 className="font-semibold">House rules and access</h2>
              <button type="button" onClick={() => setRulesSettingsConfigured(false)} className="min-h-9 rounded-lg border px-3 text-xs font-semibold">Clear PG rules</button>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={form.rules.fullDayAccess} onChange={(event) => updateForm('rules', {
                  ...form.rules,
                  fullDayAccess: event.target.checked,
                  entryTime: event.target.checked ? null : form.rules.entryTime ?? '07:00',
                  exitTime: event.target.checked ? null : form.rules.exitTime ?? '22:00',
                })} />
                Residents have 24-hour access
              </label>
              {!form.rules.fullDayAccess && <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Entry time<input type="time" value={form.rules.entryTime ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, entryTime: event.target.value || null })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" /></label>
                <label className="text-sm font-medium">Exit time<input type="time" value={form.rules.exitTime ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, exitTime: event.target.value || null })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" /></label>
              </div>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Visitors
                  <select value={form.rules.visitorPolicy} onChange={(event) => updateForm('rules', { ...form.rules, visitorPolicy: event.target.value as PropertyRules['visitorPolicy'] })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]">
                    <option value="NOT_ALLOWED">Not allowed</option><option value="COMMON_AREAS_ONLY">Common areas only</option><option value="ALLOWED_WITH_HOURS">Allowed during set hours</option><option value="ALLOWED">Allowed</option>
                  </select>
                </label>
                <label className="text-sm font-medium">Overnight guests
                  <select value={form.rules.overnightGuestPolicy} onChange={(event) => updateForm('rules', { ...form.rules, overnightGuestPolicy: event.target.value as PropertyRules['overnightGuestPolicy'] })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]">
                    <option value="NOT_ALLOWED">Not allowed</option><option value="PRIOR_APPROVAL">Prior approval required</option><option value="ALLOWED">Allowed</option>
                  </select>
                </label>
                <label className="text-sm font-medium">Outside food
                  <select value={form.rules.outsideFoodPolicy} onChange={(event) => updateForm('rules', { ...form.rules, outsideFoodPolicy: event.target.value as PropertyRules['outsideFoodPolicy'] })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 dark:border-[#4B5563] dark:bg-[#1F2937]">
                    <option value="ALLOWED">Allowed</option><option value="NOT_ALLOWED">Not allowed</option><option value="COMMON_AREAS_ONLY">Common areas only</option>
                  </select>
                </label>
                <label className="text-sm font-medium">Notice period (days)
                  <input type="number" min={0} max={180} value={form.rules.noticePeriodDays} onChange={(event) => updateForm('rules', { ...form.rules, noticePeriodDays: Number(event.target.value) })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" />
                </label>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {([
                  ['inRoomCookingAllowed', 'In-room cooking allowed'],
                  ['smokingAllowed', 'Smoking allowed'],
                  ['alcoholAllowed', 'Alcohol allowed'],
                  ['petsAllowed', 'Pets allowed'],
                ] as const).map(([key, label]) => <label key={key} className="flex min-h-11 items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 text-sm dark:border-[#374151]"><input type="checkbox" checked={form.rules[key]} onChange={(event) => updateForm('rules', { ...form.rules, [key]: event.target.checked })} />{label}</label>)}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Quiet hours start<input type="time" value={form.rules.quietHoursStart ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, quietHoursStart: event.target.value || null })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" /></label>
                <label className="text-sm font-medium">Quiet hours end<input type="time" value={form.rules.quietHoursEnd ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, quietHoursEnd: event.target.value || null })} className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-transparent px-3 dark:border-[#4B5563]" /></label>
              </div>
              <details className="rounded-xl border border-[#E2E8F0] p-4 dark:border-[#374151]">
                <summary className="cursor-pointer text-sm font-semibold">More stay policies &amp; financial terms</summary>
                <div className="mt-3 space-y-3">
                  <label className="block text-sm font-medium">Late-night entry
                    <select value={form.rules.lateNightEntryPolicy ?? 'NOT_ALLOWED'} onChange={(event) => updateForm('rules', { ...form.rules, lateNightEntryPolicy: event.target.value as NonNullable<PropertyRules['lateNightEntryPolicy']> })} className="mt-1.5 h-11 w-full rounded-lg border bg-white px-3 dark:bg-[#1F2937]">
                      <option value="NOT_ALLOWED">Not allowed</option><option value="PRIOR_APPROVAL">Prior approval</option><option value="ALLOWED">Allowed</option>
                    </select>
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {([
                      ['nightShiftAccommodation', 'Night-shift accommodation'],
                      ['familyVisitors', 'Family visitors'],
                      ['visitorRegistration', 'Visitor registration'],
                      ['foodDeliveryAllowed', 'Food delivery'],
                      ['personalRefrigeratorAllowed', 'Personal refrigerator'],
                      ['personalAppliancesAllowed', 'Personal appliances'],
                      ['roomSharingChangesAllowed', 'Room-sharing changes'],
                      ['loudMusicAllowed', 'Loud music'],
                      ['roomDecorationsAllowed', 'Room decorations'],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="flex min-h-11 items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 text-sm dark:border-[#374151]">
                        <input type="checkbox" checked={form.rules[key] ?? false} onChange={(event) => updateForm('rules', { ...form.rules, [key]: event.target.checked })} />
                        {label}
                      </label>
                    ))}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm font-medium">Minimum stay
                      <input type="number" min={0} value={form.rules.minimumStay ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, minimumStay: event.target.value ? Number(event.target.value) : null })} className="mt-1.5 h-11 w-full rounded-lg border bg-transparent px-3" />
                    </label>
                    <label className="text-sm font-medium">Minimum stay unit
                      <select value={form.rules.minimumStayUnit ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, minimumStayUnit: event.target.value ? event.target.value as NonNullable<PropertyRules['minimumStayUnit']> : null })} className="mt-1.5 h-11 w-full rounded-lg border bg-white px-3 dark:bg-[#1F2937]">
                        <option value="">Not specified</option><option value="DAYS">Days</option><option value="MONTHS">Months</option>
                      </select>
                    </label>
                    <label className="text-sm font-medium">Rent due day
                      <input type="number" min={1} max={31} value={form.rules.rentDueDay ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, rentDueDay: event.target.value ? Number(event.target.value) : null })} className="mt-1.5 h-11 w-full rounded-lg border bg-transparent px-3" />
                    </label>
                    <label className="text-sm font-medium">Grace period (days)
                      <input type="number" min={0} value={form.rules.gracePeriodDays ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, gracePeriodDays: event.target.value ? Number(event.target.value) : null })} className="mt-1.5 h-11 w-full rounded-lg border bg-transparent px-3" />
                    </label>
                    <label className="text-sm font-medium">Deposit refund (days)
                      <input type="number" min={0} value={form.rules.depositRefundPeriodDays ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, depositRefundPeriodDays: event.target.value ? Number(event.target.value) : null })} className="mt-1.5 h-11 w-full rounded-lg border bg-transparent px-3" />
                    </label>
                    {([
                      ['electricityChargesMode', 'Electricity charges'],
                      ['waterChargesMode', 'Water charges'],
                      ['maintenanceChargesMode', 'Maintenance charges'],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="text-sm font-medium">{label}
                        <select value={form.rules[key] ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, [key]: event.target.value ? event.target.value as 'INCLUDED' | 'SEPARATE' : null })} className="mt-1.5 h-11 w-full rounded-lg border bg-white px-3 dark:bg-[#1F2937]">
                          <option value="">Not specified</option><option value="INCLUDED">Included</option><option value="SEPARATE">Separate</option>
                        </select>
                      </label>
                    ))}
                    {([
                      ['commonAreaCleanlinessPolicy', 'Common-area cleanliness'],
                      ['wasteDisposalPolicy', 'Waste disposal'],
                      ['earlyCheckoutPolicy', 'Early checkout'],
                      ['rentRefundPolicy', 'Rent refund'],
                      ['roomTransferPolicy', 'Room transfer'],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="text-sm font-medium">{label}
                        <input value={form.rules[key] ?? ''} onChange={(event) => updateForm('rules', { ...form.rules, [key]: event.target.value || null })} className="mt-1.5 h-11 w-full rounded-lg border bg-transparent px-3" />
                      </label>
                    ))}
                  </div>
                </div>
              </details>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Custom rules</h3>
                  <button type="button" onClick={() => updateForm('rules', { ...form.rules, customRules: [...form.rules.customRules, { title: '', description: '' }] })} className="min-h-10 rounded-lg border border-[#047857] px-3 text-sm font-semibold text-[#047857]">Add rule</button>
                </div>
                {form.rules.customRules.map((rule, index) => (
                  <fieldset key={index} className="grid gap-2 rounded-lg border p-3">
                    <legend className="px-1 text-xs font-semibold">Rule {index + 1}</legend>
                    <input maxLength={100} value={rule.title} onChange={(event) => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} placeholder="Rule title" className="h-10 rounded-lg border px-3 text-sm" />
                    <textarea maxLength={300} rows={2} value={rule.description} onChange={(event) => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item) })} placeholder="Rule description" className="rounded-lg border p-3 text-sm" />
                    <div className="flex justify-end gap-2">
                      <button type="button" disabled={index === 0} onClick={() => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.map((item, itemIndex) => itemIndex === index - 1 ? rule : itemIndex === index ? form.rules.customRules[index - 1] : item) })} className="rounded border p-2 disabled:opacity-40"><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" disabled={index === form.rules.customRules.length - 1} onClick={() => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.map((item, itemIndex) => itemIndex === index ? form.rules.customRules[index + 1] : itemIndex === index + 1 ? rule : item) })} className="rounded border p-2 disabled:opacity-40"><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" onClick={() => updateForm('rules', { ...form.rules, customRules: form.rules.customRules.filter((_, itemIndex) => itemIndex !== index) })} className="rounded border p-2 text-red-600"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </fieldset>
                ))}
              </div>
              </section>}
            </>}
          </div>
        )}

        {step === 6 && isApprovedProperty && (
          <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#374151] dark:bg-[#111827]">
            <div className="rounded-xl bg-[#F0FDF4] p-4 text-sm dark:bg-emerald-950/30">
              <h2 className="font-semibold">Review your property</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {([
                  ['Basic information', 1],
                  ['Property location', 2],
                  ['Property photos', 3],
                  ...(editingExisting ? [['Facilities', 4]] as [string, number][] : []),
                  ...(editingExisting ? [['Food & mess', 5], ['PG rules', 5]] as [string, number][] : []),
                ] as Array<[string, number]>).map(([label, targetStep]) => (
                  <button key={label} type="button" onClick={() => {
                    if (label === 'Food & mess') setFocusedSection('food');
                    else if (label === 'PG rules') setFocusedSection('rules');
                    else if (label === 'Facilities') setFocusedSection('facilities');
                    else setFocusedSection(label === 'Property location' ? 'location' : label === 'Property photos' ? 'photos' : 'basic');
                    setStep(targetStep);
                  }} className="min-h-10 rounded-lg border border-[#047857]/30 bg-white px-3 text-left text-xs font-semibold text-[#047857] dark:bg-[#111827]">
                    Edit {label}
                  </button>
                ))}
              </div>
              {editingExisting && <PropertySubmissionReview data={getDraftData()} amenityNames={form.amenityCodes.map((code) => amenities.find((item) => item.amenityCode === code)?.amenityName ?? code)} photos={verifiedPhotos.map((item) => ({ id: item.photo.id, url: item.localUrl || item.photo.mediaUrl, isCover: item.photo.isCover }))} />}
              <p className="mt-2">{form.propertyName || 'PG name'} · {form.category}</p>
              <p className="mt-1 text-[#64748B]">{form.locality}, {form.city}, {form.state} · {form.pinCode}</p>
              <p className="mt-1">{submissionPhotoCount} {propertyId ? 'verified' : 'selected'} photographs</p>
              {editingExisting && <>
                <p className="mt-1">{form.amenityCodes.length} facilities</p>
                <p className="mt-1">{form.food.food_available ? 'Food available' : 'No food'} · {form.foodMenu.filter((entry) => entry.isAvailable).length} available menu slots</p>
                <p className="mt-1">Access: {form.rules.fullDayAccess ? '24 hours' : `${form.rules.entryTime ?? 'Not set'}–${form.rules.exitTime ?? 'Not set'}`} · {form.rules.noticePeriodDays} days notice</p>
              </>}
              {reviewPhotos.length > 0 && <div className="mt-3 flex gap-2 overflow-x-auto">
                {reviewPhotos.map((item, index) => (
                  <img key={item.photo.id} src={item.localUrl || item.photo.mediaUrl || ''} alt={`Property photo ${index + 1}`} className="h-20 w-28 rounded-lg object-cover" />
                ))}
              </div>}
              <p className="mt-2 text-xs text-[#64748B]">The submitted version is visible in the Admin review queue. Tenant Explore displays listings only after approval and location verification.</p>
            </div>
            <label className="flex gap-3 rounded-xl border border-[#E2E8F0] p-3 text-sm dark:border-[#374151]">
              <input type="checkbox" checked={declarationAccepted} onChange={(event) => setDeclarationAccepted(event.target.checked)} />
              <span>I confirm that the information is accurate and I am authorized to manage this property.</span>
            </label>
          </div>
        )}

        {isApprovedProperty && focusedSection === 'food' && (!isFoodModulePage || foodEditorTab === 'menu') && foodSettingsConfigured && form.food.food_available && (isFoodModulePage ? <div>{form.food.menu_configuration_mode === 'NOT_CONFIGURED' ? <p className="owner-food-empty-menu">Weekly menu is not configured.</p> : <FoodWeeklyPreview menu={applyDefaultMealTimings(form.foodMenu, form.food.default_meal_timings)} />}</div> : <details className="rounded-xl border p-4"><summary className="min-h-11 cursor-pointer font-semibold">Weekly Preview</summary><div className="grid gap-3 sm:grid-cols-2">{[1,2,3,4,5,6,7].map(day => <article key={day} className="rounded-lg border p-3"><h3 className="font-semibold">{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][day-1]}</h3>{createDefaultFoodMenu(form.foodMenu).filter(entry=>entry.dayOfWeek===day).map(entry=><p key={entry.mealType} className="text-sm">{entry.mealType}: {entry.isAvailable ? `${entry.dishes.join(', ')} (${entry.startTime || 'Not set'}-${entry.endTime || 'Not set'})` : 'Unavailable'}</p>)}</article>)}</div></details>)}
        {previewOpen && isApprovedProperty && <PropertyModulePreview data={focusedSection === 'food' ? { food: foodSettingsConfigured ? getDraftData().food : null, menu: foodSettingsConfigured ? getDraftData().food_menu : [] } : focusedSection === 'rules' ? { rules: rulesSettingsConfigured ? getDraftData().rules : null } : focusedSection === 'facilities' ? { amenities: form.amenityCodes, settings: form.amenitySettings, timings: form.serviceTimings } : focusedSection === 'photos' ? photos.map(item => ({ cover: item.photo.isCover, status: item.state })) : focusedSection === 'location' ? { location: getDraftData().location, nearbyFacilities: form.nearbyFacilities } : { propertyName: form.propertyName, category: form.category, accommodation: form.accommodationType, establishedYear: form.establishedYear, managedBy: form.managedBy, contactName: form.contactName, primaryMobile: form.primaryMobile, alternateMobile: form.alternateMobile, whatsapp: form.whatsappContact, contactHours: form.preferredContactHours, visitingHours: form.propertyVisitingHours, description: form.description }} />}
        </div>
        <div className={`op-wizard-actions sticky bottom-0 z-10 -mx-4 gap-3 border-t border-[#E2E8F0] bg-white/95 px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur dark:border-[#374151] dark:bg-[#111827]/95 sm:-mx-0 sm:rounded-xl sm:border sm:px-4 ${isFacilityEditor ? 'op-facility-wizard-actions' : isRulesEditor ? 'op-rules-wizard-actions' : 'flex flex-wrap items-center justify-between'}`}>
          <button type="button" disabled={saving} onClick={() => {
            if (isFoodModulePage && onModuleClose) {
              onModuleClose();
            } else if (isApprovedProperty) {
              setWizardOpen(false);
              setSearchParams({});
              navigate(`/owner/properties/${propertyId}/edit`);
            } else if (step === 1) closeWizard();
            else if (!isApprovedProperty && step > 3) void moveToStep(3);
            else void moveToStep(step - 1);
          }} className="min-h-11 rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold dark:border-[#4B5563]">
            {(isFoodModulePage || isRulesEditor) && <ArrowLeft size={16} />}{step === 1 ? 'Cancel' : 'Back'}
          </button>
          <div className={isFacilityEditor ? 'op-facility-wizard-action-group' : isRulesEditor ? 'op-rules-wizard-action-group' : 'flex flex-wrap gap-2'}>
            {isApprovedProperty ? (
              <><button type="button" onClick={() => setPreviewOpen(!previewOpen)} className={`min-h-11 rounded-lg border px-3 ${isFacilityEditor || isRulesEditor ? 'op-facility-action-outline' : ''}`}>{(isFoodModulePage || isFacilityEditor || isRulesEditor) && <Eye size={16} aria-hidden="true" />}Preview Changes</button><button type="button" disabled={saving || !hasApprovedRevisionChanges} onClick={() => void saveFocusedModule()} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${isFacilityEditor || isRulesEditor ? 'op-facility-action-outline' : 'bg-[#047857] text-white'}`}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : (isFoodModulePage || isFacilityEditor || isRulesEditor ? <Save className="h-4 w-4" /> : <Check className="h-4 w-4" />)} Save Changes
              </button><button type="button" disabled={saving || !draftRevisionId || hasApprovedRevisionChanges} onClick={() => { setSaving(true); setError(''); void submitProperty(propertyId!).then(() => onModuleClose ? onModuleClose() : navigate(`/owner/properties/${propertyId}/edit`)).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Submission failed')).finally(() => setSaving(false)); }} className={`min-h-11 rounded-lg border px-3 disabled:opacity-50 ${isFacilityEditor ? 'op-facility-action-submit' : isRulesEditor ? 'op-rules-action-submit' : ''}`}>{(isFoodModulePage || isFacilityEditor || isRulesEditor) && <Send size={16} aria-hidden="true" />}Submit for Approval</button></>
            ) : (
              step < 3 ? (
                <button type="button" disabled={saving} onClick={() => void moveToStep(step + 1)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50">
                  Continue <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button type="button" disabled={saving || !submissionReady} onClick={() => void finishSubmit()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {originalApprovalStatus === 'CORRECTIONS_REQUIRED' ? 'Resubmit for Approval' : 'Submit for Approval'}
                </button>
              )
            )}
          </div>
        </div>
      </section></HomeEntranceContext.Provider>
    );
  }

  return (
    <HomeEntranceContext.Provider value={enteredAt}><section className="op-page op-list space-y-5 pb-20">
      {qrTarget && <PropertyQrDialog propertyId={qrTarget.id} propertyName={qrTarget.propertyName} propertyCode={qrTarget.propertyCode} propertyCategory={qrTarget.propertyCategory} city={qrTarget.location?.city} locality={qrTarget.location?.locality} initialStatus={qrTarget.qrStatus} role="owner" canGenerate={false} onClose={() => setQrTarget(null)} />}
      {restoringWizard && <p role="status" className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-sm text-[#64748B] dark:border-[#374151] dark:bg-[#111827]">Restoring your saved property wizard…</p>}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h1><HomeText>Your Properties</HomeText></h1><div className="op-muted">{loading ? <Skeleton className="h-3 w-32" /> : loadError ? 'Count unavailable' : statusCounts.ALL == null ? 'Property count unavailable' : <HomeText>{`${statusCounts.ALL} ${statusCounts.ALL === 1 ? 'registered property' : 'registered properties'}${search ? ' matching your search' : ''}`}</HomeText>}</div></div>
        <button type="button" disabled={restoringWizard} onClick={openNewWizard} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50"><Plus className="h-4 w-4" />Add PG</button>
      </header>
      {savedRegistrationAvailable && <button type="button" disabled={restoringWizard} onClick={() => {
        rememberListing();
        restoredUserId.current = null;
        setSearchParams({ wizard: '1' });
      }} className="self-start text-xs font-semibold text-emerald-700 dark:text-emerald-300 underline">Resume saved registration</button>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}
      {loadError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><span>{loadError}</span><button type="button" onClick={() => setRefreshVersion((value) => value + 1)} className="inline-flex min-h-9 items-center gap-1 font-semibold"><RefreshCw className="h-4 w-4" />Retry</button></div>}
      {<>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
          <input maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search property, city or locality" aria-label="Search properties" className="h-12 w-full rounded-xl border border-[#E2E8F0] bg-white pl-10 pr-3 text-sm dark:border-[#374151] dark:bg-[#111827]" />
        </label>
        <div className="op-status-filters" role="group" aria-label="Filter properties by status">
          {PROPERTY_STATUS_FILTERS.map(([key, label]) => {
            const count = statusCounts[key];
            const selected = statusFilter === key;
            return <HomeSection key={key} delay={350 + PROPERTY_STATUS_FILTERS.findIndex(([status]) => status === key) * 35}><button type="button" aria-pressed={selected} onClick={() => setStatusFilter(key)}><HomeText>{label}</HomeText>{loading ? <Skeleton className="h-3 w-4" /> : <span>{loadError || count == null ? 'Unavailable' : count}</span>}</button></HomeSection>;
          })}
        </div>
      </>}
      {loading ? (
        <div className="space-y-3" aria-label="Loading properties" role="status">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-32 w-full" />)}</div>
      ) : loadError ? null : records.length === 0 && !search && statusFilter === 'ALL' ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center dark:border-[#374151] dark:bg-[#111827]"><MapPin className="mx-auto h-8 w-8 text-[#047857]" /><h2 className="mt-3 font-semibold">No properties yet</h2><p className="mt-1 text-sm text-[#64748B]">Start a draft to register your first PG.</p><button type="button" onClick={openNewWizard} className="mt-4 min-h-11 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white">Add PG</button></div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center dark:border-[#374151] dark:bg-[#111827]"><Search className="mx-auto h-8 w-8 text-[#64748B]" /><h2 className="mt-3 font-semibold">No matching properties</h2><p className="mt-1 text-sm text-[#64748B]">Try a different search or status filter.</p></div>
      ) : (
        <div className="space-y-3">
          {visibleRecords.map((property, index) => {
            const cover = property.photos.find((photo) => photo.isCover) ?? property.photos[0];
            const location = property.location;
            return (
              <HomeSection key={property.id} delay={500 + index * 35} className="op-property-card">
              <Link to={`/owner/properties/${property.id}`} onClick={rememberListing} className="flex min-h-[112px] items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-3 transition-colors hover:border-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#047857] dark:border-[#374151] dark:bg-[#111827]">
                  {cover?.mediaUrl
                    ? <img src={cover.mediaUrl} alt="" className="h-20 w-24 shrink-0 rounded-xl object-cover sm:h-24 sm:w-28" loading="lazy" />
                    : <div className="grid h-20 w-24 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 sm:h-24 sm:w-28"><ImagePlus className="h-6 w-6" /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="min-w-0 truncate text-sm font-semibold sm:text-base"><HomeText>{property.propertyName || 'Draft property'}</HomeText></h2>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold sm:text-xs ${property.approvalStatus === 'APPROVED' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : property.approvalStatus === 'REJECTED' ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300' : ['CORRECTIONS_REQUIRED', 'PENDING'].includes(property.approvalStatus) ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>{readablePropertyValue(property.approvalStatus)}</span>
                    </div>
                    <p className="mt-1 truncate text-xs text-[#64748B] sm:text-sm"><Users size={14} aria-hidden="true" />{property.propertyCategory || 'Category not set'}</p>
                    <p className="mt-1 truncate text-xs text-[#64748B]"><MapPin size={14} aria-hidden="true" />{[location?.locality, location?.city].filter(Boolean).join(', ') || 'Location not set'}</p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
              </Link>
              {(property.approvalStatus === 'APPROVED' || property.qrStatus === 'READY') && <button type="button" onClick={() => setQrTarget(property)} className="op-card-qr mt-2 min-h-11 rounded-lg border border-emerald-200 px-4 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><QrCode size={15} />{property.qrStatus === 'READY' ? 'View QR' : property.qrStatus === 'PENDING' ? 'QR generating' : property.qrStatus === 'FAILED' ? 'QR temporarily unavailable' : 'QR not generated'}</button>}
              </HomeSection>
            );
          })}
        </div>
      )}
      {!loading && totalCount > PROPERTY_PAGE_SIZE && <nav className="flex items-center justify-between" aria-label="Property pagination">
        <button type="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))} className="min-h-10 rounded-lg border px-3 text-sm disabled:opacity-50">Previous</button>
        <span className="text-sm text-[#64748B]">Page {page + 1} of {pageCount}</span>
        <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} className="min-h-10 rounded-lg border px-3 text-sm disabled:opacity-50">Next</button>
      </nav>}

      {/* Delete / Archive confirmation modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <section className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 dark:bg-[#111827]">
            <header className="flex items-start justify-between gap-3">
              <div>
                <h2 id="delete-confirm-title" className="font-semibold">
                  Archive Property
                </h2>
                <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {deleteTarget.propertyName || 'Draft property'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setDeleteTarget(null); setSearchParams({}); }}
                aria-label="Close"
                className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">
              Archiving hides this property from your dashboard and all public listings. Its database records, photographs, revisions, and history are retained. Only an authorized Super Admin can request permanent deletion.
            </p>
            {loadError && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
                {loadError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteInProgress}
                onClick={() => { setDeleteTarget(null); setSearchParams({}); }}
                className="min-h-10 rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold dark:border-[#4B5563] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteInProgress}
                onClick={async () => {
                  if (!deleteTarget) return;
                  setDeleteInProgress(true);
                  setLoadError('');
                  try {
                    await archiveProperty(deleteTarget.id);
                    setNotice(`"${deleteTarget.propertyName || 'Property'}" has been archived.`);
                    setDeleteTarget(null);
                    setSearchParams({});
                    setRefreshVersion((value) => value + 1);
                  } catch (reason) {
                    setLoadError(reason instanceof Error ? reason.message : 'Action could not be completed.');
                  } finally {
                    setDeleteInProgress(false);
                  }
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {deleteInProgress && <Loader2 className="h-4 w-4 animate-spin" />}
                Archive property
              </button>
            </div>
          </section>
        </div>
      )}
      {confirmClearFood && (
        <PropertyDialog
          title="Clear Food & Mess settings?"
          description="This change will be included the next time you save this property module."
          onClose={() => setConfirmClearFood(false)}
          footer={<>
            <button type="button" onClick={() => setConfirmClearFood(false)} className={propertyDialogButton}>Cancel</button>
            <button type="button" onClick={() => { setFoodSettingsConfigured(false); setConfirmClearFood(false); }} className="min-h-11 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white">Clear settings</button>
          </>}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">The food settings will remain unchanged until you save the module.</p>
        </PropertyDialog>
      )}
    </section></HomeEntranceContext.Provider>
  );
};
