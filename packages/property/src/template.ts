// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How a property agency works: its listings, its three kinds of deal (a ready home, off-plan, a rental) and how enquiries are
 * followed up. A template is data, published as a version that never changes; a deal keeps the version it started on, so a
 * change here needs a new version number.
 */
import type { CatalogueField, CoreServiceType, CoreTemplate, CoreTemplateStep, FormField, LocalizedText, TemplateCatalogue } from '@snapledger/crm-core';
import russian from './template.ru.json';

export const REAL_ESTATE_TEMPLATE_ID = 'real_estate';
export const REAL_ESTATE_TEMPLATE_VERSION = '1.0.0';

const RU: Readonly<Record<string, string | undefined>> = russian;
/** Four languages here, the Russian from template.ru.json by its English. */
const t = (en: string, ar: string, fr: string, zh: string): LocalizedText => ({ en, ar, fr, zh, ...(RU[en] ? { ru: RU[en] } : {}) });
const field = (id: string, kind: FormField['kind'], names: LocalizedText): FormField => ({ id, kind, names, required: false });

const PROPERTY = field('property', 'text', t('Property they asked about', 'العقار المطلوب', 'Bien demandé', '咨询的房源'));
const AREAS = field('areas', 'text', t('Areas they like', 'المناطق المفضلة', 'Quartiers souhaités', '意向区域'));
const BEDROOMS = field('bedrooms', 'text', t('Bedrooms', 'غرف النوم', 'Chambres', '卧室数'));
const TIMING = field('timing', 'text', t('When they want to move', 'موعد الانتقال', 'Date d’emménagement souhaitée', '希望入住时间'));
const NOTES = field('notes', 'textarea', t('Notes', 'ملاحظات', 'Notes', '备注'));
const budget = (names: LocalizedText) => field('budget', 'number', names);

const step = (id: string, waitingOn: CoreTemplateStep['waitingOn'], names: LocalizedText): CoreTemplateStep => ({ id, names, waitingOn, actions: [] });

const service = (id: string, names: LocalizedText, fields: FormField[], steps: CoreTemplateStep[]): CoreServiceType => ({
  id, names, questionnaire: [],
  wizard: [
    { id: 'wants', kind: 'form', names: t('What the customer is looking for', 'ما يبحث عنه العميل', 'Ce que recherche le client', '客户需求'), fields },
    { id: 'review_sign', kind: 'review_sign', names: t('Review', 'المراجعة', 'Vérification', '核对'), fields: [] },
  ],
  steps,
});

const VIEWING = step('viewing', 'staff',
  t('Viewing', 'المعاينة', 'Visite', '看房'));

const fact = (id: string, kind: CatalogueField['kind'], names: LocalizedText, more: Partial<CatalogueField> = {}): CatalogueField => ({ id, kind, names, ...more });

/** What the agency offers. The owner, the unit and the lowest price stay with the agency's own people. */
export const HOMES_CATALOGUE_ID = 'homes';
const HOMES: TemplateCatalogue = {
  id: HOMES_CATALOGUE_ID,
  names: t('Listings', 'العقارات', 'Annonces', '房源'),
  fields: [
    fact('kind', 'select', t('Type', 'النوع', 'Type', '类型'), { options: [
      { id: 'ready', names: t('Ready', 'جاهز', 'Achevé', '现房') }, { id: 'off_plan', names: t('Off-plan', 'على الخارطة', 'Sur plan', '期房') },
      { id: 'rent', names: t('For rent', 'للإيجار', 'À louer', '出租') }, { id: 'commercial', names: t('Commercial', 'تجاري', 'Commercial', '商业') },
    ] }),
    fact('area', 'text', t('Area', 'المنطقة', 'Quartier', '区域'), { translated: true }),
    fact('bedrooms', 'number', t('Bedrooms', 'غرف النوم', 'Chambres', '卧室'), { help: t('0 for a studio; leave empty for an office.', '0 للاستوديو، واتركه فارغًا للمكتب.', '0 pour un studio ; vide pour un bureau.', '开间填 0，办公室留空。') }),
    fact('bathrooms', 'number', t('Bathrooms', 'الحمامات', 'Salles de bain', '卫生间')),
    fact('sqft', 'number', t('Size (sq ft)', 'المساحة (قدم مربعة)', 'Surface (pieds carrés)', '面积（平方尺）')),
    fact('service_charge', 'number', t('Service charge (per sq ft a year)', 'رسوم الخدمة (للقدم المربعة سنويًا)', 'Charges (par pied carré et par an)', '物业费（每平方尺每年）')),
    fact('parking', 'number', t('Parking bays', 'مواقف السيارات', 'Places de parking', '车位')),
    fact('handover', 'text', t('Handover', 'التسليم', 'Livraison', '交房'), { help: t('For off-plan homes: 2028 Q3', 'للعقارات على الخارطة: 2028 Q3', 'Pour un bien sur plan : 2028 Q3', '期房填写，例如 2028 Q3') }),
    fact('points', 'textarea', t('Good to know, one point a line', 'معلومات مفيدة، نقطة في كل سطر', 'Bon à savoir, un point par ligne', '亮点，每行一条'), { translated: true }),
    fact('permit', 'text', t('Advertising permit number', 'رقم تصريح الإعلان', 'Numéro du permis de publicité', '广告许可编号')),
    fact('permit_until', 'date', t('Permit valid until', 'التصريح صالح حتى', 'Permis valable jusqu’au', '许可有效期至')),
    fact('unit', 'text', t('Building and unit', 'المبنى والوحدة', 'Immeuble et lot', '楼栋与单元'), { internal: true }),
    fact('owner', 'text', t('Owner and phone', 'المالك وهاتفه', 'Propriétaire et téléphone', '业主与电话'), { internal: true }),
    fact('lowest_price', 'money', t('Lowest price the owner takes', 'أدنى سعر يقبله المالك', 'Prix minimum accepté par le propriétaire', '业主可接受的最低价'), { internal: true }),
  ],
  publish: { requires: ['kind', 'area', 'sqft', 'permit'], notExpired: ['permit_until'], minPhotos: 1 },
};

export const REAL_ESTATE_TEMPLATE: CoreTemplate = {
  id: REAL_ESTATE_TEMPLATE_ID,
  version: REAL_ESTATE_TEMPLATE_VERSION,
  catalogues: [HOMES],
  followUp: {
    stages: { meeting: t('Viewing', 'المعاينة', 'Visite', '看房'), quoted: t('Offer', 'العرض', 'Offre', '出价') },
    assign: 'item_then_turn', ownOnly: true, answerWithinMinutes: 120,
    hours: { days: [1, 2, 3, 4, 5, 6], from: '09:00', to: '18:00' },
  },
  serviceTypes: [
    service('sale', t('Ready property sale', 'بيع عقار جاهز', 'Vente d’un bien achevé', '现房买卖'), [
      PROPERTY, AREAS, BEDROOMS, budget(t('Budget', 'الميزانية', 'Budget', '预算')),
      field('finance', 'text', t('Cash or mortgage', 'نقدًا أو برهن عقاري', 'Comptant ou crédit', '全款或按揭')), TIMING, NOTES,
    ], [
      VIEWING,
      step('offer', 'customer', t('Offer and agreement', 'العرض والاتفاق', 'Offre et accord', '出价与签约')),
      step('noc', 'authority', t('Developer’s no-objection certificate', 'شهادة عدم ممانعة من المطوّر', 'Certificat de non-objection du promoteur', '开发商无异议证明')),
      step('transfer', 'authority', t('Transfer of ownership', 'نقل الملكية', 'Transfert de propriété', '产权过户')),
      step('handover', 'staff', t('Keys and handover', 'تسليم المفاتيح', 'Remise des clés', '交房')),
    ]),
    service('off_plan', t('Off-plan sale', 'بيع على الخارطة', 'Vente sur plan', '期房买卖'), [
      PROPERTY, AREAS, BEDROOMS, budget(t('Budget', 'الميزانية', 'Budget', '预算')),
      field('payment_plan', 'text', t('Payment plan they prefer', 'خطة الدفع المفضلة', 'Échéancier souhaité', '意向付款计划')), NOTES,
    ], [
      step('consultation', 'staff', t('Project presentation', 'عرض المشروع', 'Présentation du projet', '项目介绍')),
      step('reservation', 'customer', t('Reservation', 'الحجز', 'Réservation', '认购')),
      step('agreement', 'customer', t('Sale and purchase agreement', 'اتفاقية البيع والشراء', 'Contrat de vente', '买卖合同')),
      step('registration', 'authority', t('Registration of the sale', 'تسجيل البيع', 'Enregistrement de la vente', '合同登记')),
    ]),
    service('rental', t('Rental', 'إيجار', 'Location', '租赁'), [
      PROPERTY, AREAS, BEDROOMS, budget(t('Yearly rent', 'الإيجار السنوي', 'Loyer annuel', '年租金')),
      field('cheques', 'text', t('Number of cheques', 'عدد الشيكات', 'Nombre de chèques', '支票期数')), TIMING, NOTES,
    ], [
      VIEWING,
      step('offer', 'customer', t('Terms agreed', 'الاتفاق على الشروط', 'Conditions acceptées', '商定条件')),
      step('contract', 'customer', t('Tenancy contract', 'عقد الإيجار', 'Contrat de location', '租约')),
      step('registration', 'authority', t('Ejari registration', 'التسجيل في إيجاري', 'Enregistrement Ejari', 'Ejari 登记')),
      step('handover', 'staff', t('Keys and move-in', 'تسليم المفاتيح والانتقال', 'Remise des clés et entrée', '交钥匙入住')),
    ]),
  ],
};
