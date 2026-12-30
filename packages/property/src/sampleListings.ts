// SPDX-License-Identifier: AGPL-3.0-or-later
/** The sample agency's ten listings. Every one is fictional and shown as "Sample listing": no real unit, building or permit. */
export type Locale4 = 'en' | 'ar' | 'ru' | 'zh';
export type ListingKind = 'ready' | 'off_plan' | 'rent' | 'commercial';
type Words = Readonly<Record<Locale4, string>>;
type Lists = Readonly<Record<Locale4, readonly string[]>>;

export interface SampleListing {
  ref: string;
  kind: ListingKind;
  area: 'business_bay' | 'downtown' | 'marina' | 'jlt' | 'jvc' | 'creek_harbour' | 'palm' | 'arabian_ranches';
  /** 0 = a studio; null = not a home. */
  bedrooms: number | null;
  bathrooms: number;
  sqft: number;
  /** AED; a rental's is per year. */
  price: number;
  /** AED per square foot per year. */
  serviceCharge: number;
  parking: number;
  /** Off-plan: the handover, e.g. "2028 Q3". */
  handover?: string;
  photo: string;
  title: Words;
  lead: Words;
  points: Lists;
}

const w = (en: string, ar: string, ru: string, zh: string): Words => ({ en, ar, ru, zh });
const l = (en: string[], ar: string[], ru: string[], zh: string[]): Lists => ({ en, ar, ru, zh });

export const SAMPLE_LISTINGS: readonly SampleListing[] = [
  {
    ref: 'MR-101', kind: 'ready', area: 'business_bay', bedrooms: 2, bathrooms: 3, sqft: 1240, price: 2_390_000, serviceCharge: 17, parking: 1, photo: 'canal',
    title: w('Two bedrooms with a canal view', 'شقة بغرفتي نوم وإطلالة على القناة', 'Две спальни с видом на канал', '两房，运河景观'),
    lead: w('A corner flat on a middle floor. Both bedrooms face the water, and the living room opens onto a balcony wide enough for a table.', 'شقة زاوية في طابق متوسط. تطل غرفتا النوم على الماء، وتنفتح الصالة على شرفة تتسع لطاولة.', 'Угловая квартира на среднем этаже. Обе спальни выходят на воду, а из гостиной — балкон, где поместится стол.', '中间楼层的转角单位。两间卧室都朝水，客厅外的阳台放得下一张餐桌。'),
    points: l(['Vacant on transfer', 'Fitted kitchen with appliances', 'Pool and gym on the third floor'], ['شاغرة عند نقل الملكية', 'مطبخ مجهز بالأجهزة', 'مسبح وصالة رياضية في الطابق الثالث'], ['Свободна на момент сделки', 'Кухня со встроенной техникой', 'Бассейн и спортзал на третьем этаже'], ['过户时空置', '厨房配齐电器', '三楼有泳池和健身房']),
  },
  {
    ref: 'MR-102', kind: 'ready', area: 'downtown', bedrooms: 3, bathrooms: 4, sqft: 1690, price: 3_150_000, serviceCharge: 22, parking: 2, photo: 'tower',
    title: w('Three bedrooms on a high floor', 'ثلاث غرف نوم في طابق مرتفع', 'Три спальни на высоком этаже', '三房，高楼层'),
    lead: w('Floor-to-ceiling glass on two sides and a separate kitchen. The metro is a ten-minute walk, mostly in the shade.', 'واجهات زجاجية من الأرض إلى السقف على جهتين ومطبخ منفصل. المترو على بُعد عشر دقائق سيرًا، ومعظم الطريق مظلل.', 'Панорамные окна на две стороны и отдельная кухня. До метро десять минут пешком, почти всё время в тени.', '两面落地玻璃，独立厨房。步行十分钟到地铁，大半路程有遮荫。'),
    points: l(['Maid’s room and laundry', 'Two parking bays side by side', 'Tenant leaves in March'], ['غرفة للعاملة وغرفة غسيل', 'موقفان متجاوران', 'المستأجر يغادر في مارس'], ['Комната для персонала и прачечная', 'Два соседних парковочных места', 'Арендатор съезжает в марте'], ['带保姆房和洗衣房', '两个相邻车位', '现租客三月搬离']),
  },
  {
    ref: 'MR-103', kind: 'off_plan', area: 'marina', bedrooms: 1, bathrooms: 2, sqft: 760, price: 1_480_000, serviceCharge: 18, parking: 1, handover: '2028 Q3', photo: 'marina',
    title: w('One bedroom, a short walk from the marina', 'غرفة نوم واحدة على مقربة من المارينا', 'Одна спальня рядом с мариной', '一房，步行可到码头'),
    lead: w('A compact plan with no wasted corridor. Sixty per cent is paid during construction and forty per cent at handover.', 'مخطط مدمج بلا ممرات ضائعة. يُدفع ستون بالمئة أثناء الإنشاء وأربعون بالمئة عند التسليم.', 'Компактная планировка без лишних коридоров. Шестьдесят процентов оплачивается во время строительства, сорок — при передаче.', '户型紧凑，没有浪费的走道。建设期付 60%，交房付 40%。'),
    points: l(['60/40 payment plan', 'Balcony facing south-west', 'Shared workspace in the lobby'], ['خطة دفع 60/40', 'شرفة باتجاه الجنوب الغربي', 'مساحة عمل مشتركة في الردهة'], ['Рассрочка 60/40', 'Балкон на юго-запад', 'Рабочая зона в лобби'], ['60/40 付款计划', '阳台朝西南', '大堂设共享办公区']),
  },
  {
    ref: 'MR-104', kind: 'ready', area: 'jlt', bedrooms: 4, bathrooms: 5, sqft: 3480, price: 5_900_000, serviceCharge: 16, parking: 3, photo: 'terrace',
    title: w('Penthouse with a terrace', 'بنتهاوس مع تراس', 'Пентхаус с террасой', '顶层公寓，带露台'),
    lead: w('Four bedrooms around a terrace that gets shade from noon. The owner replaced the air conditioning last year.', 'أربع غرف نوم حول تراس يصله الظل من الظهيرة. استبدل المالك أجهزة التكييف العام الماضي.', 'Четыре спальни вокруг террасы, которая с полудня в тени. Кондиционеры заменены в прошлом году.', '四间卧室围绕露台，中午之后就有阴凉。业主去年更换了空调。'),
    points: l(['900 sq ft terrace', 'Air conditioning replaced last year', 'Private lift lobby'], ['تراس بمساحة 900 قدم مربعة', 'تكييف جديد منذ العام الماضي', 'ردهة مصعد خاصة'], ['Терраса 900 кв. футов', 'Новые кондиционеры', 'Собственный лифтовый холл'], ['900 平方尺露台', '去年更换空调', '独立电梯厅']),
  },
  {
    ref: 'MR-105', kind: 'off_plan', area: 'creek_harbour', bedrooms: 2, bathrooms: 2, sqft: 1080, price: 2_050_000, serviceCharge: 15, parking: 1, handover: '2029 Q1', photo: 'creek',
    title: w('Two bedrooms facing the creek park', 'غرفتا نوم تطلان على حديقة الخور', 'Две спальни с видом на парк у залива', '两房，正对河滨公园'),
    lead: w('Every room has a window onto the park. Ten per cent holds the unit, and the rest follows the building work.', 'لكل غرفة نافذة على الحديقة. عشرة بالمئة لحجز الوحدة، والباقي بحسب تقدم البناء.', 'Окна всех комнат выходят в парк. Десять процентов — бронь, остальное по ходу строительства.', '每个房间都有窗朝向公园。10% 即可认购，余款随工程进度支付。'),
    points: l(['10% to reserve', 'Nursery planned on site', 'Cycle track at the door'], ['10% للحجز', 'حضانة ضمن المشروع', 'مسار دراجات عند المدخل'], ['Бронь — 10%', 'Детский сад на территории', 'Велодорожка у входа'], ['认购付 10%', '项目内规划幼儿园', '门口就是自行车道']),
  },
  {
    ref: 'MR-106', kind: 'ready', area: 'arabian_ranches', bedrooms: 4, bathrooms: 5, sqft: 3150, price: 4_750_000, serviceCharge: 4, parking: 2, photo: 'villa',
    title: w('Family villa with a planted garden', 'فيلا عائلية بحديقة مزروعة', 'Семейная вилла с садом', '家庭别墅，花园已成形'),
    lead: w('A single row house with no neighbours behind. The trees are ten years old and shade the kitchen all summer.', 'فيلا في صف واحد دون جيران من الخلف. عمر الأشجار عشر سنوات وتظلل المطبخ طوال الصيف.', 'Вилла в один ряд, сзади соседей нет. Деревьям десять лет, летом они затеняют кухню.', '单排别墅，屋后没有邻居。树龄十年，整个夏天为厨房遮荫。'),
    points: l(['Ground-floor guest room', 'Room for a pool', 'School bus stops at the gate'], ['غرفة ضيوف في الطابق الأرضي', 'مساحة لمسبح', 'تتوقف حافلة المدرسة عند البوابة'], ['Гостевая на первом этаже', 'Есть место для бассейна', 'Школьный автобус у ворот'], ['一楼有客房', '可加建泳池', '校车停在小区门口']),
  },
  {
    ref: 'MR-107', kind: 'rent', area: 'jvc', bedrooms: 1, bathrooms: 2, sqft: 820, price: 88_000, serviceCharge: 0, parking: 1, photo: 'living',
    title: w('Furnished one bedroom', 'غرفة نوم واحدة مفروشة', 'Меблированная квартира с одной спальней', '一房，带全套家具'),
    lead: w('Ready to move into with two suitcases. The rent is taken in up to four cheques, and the owner covers the maintenance.', 'جاهزة للسكن فورًا. يُدفع الإيجار بما يصل إلى أربعة شيكات، ويتحمل المالك الصيانة.', 'Можно въехать с двумя чемоданами. Аренда — до четырёх чеков, обслуживание за счёт владельца.', '拎包即可入住。租金最多分四张支票，维修由业主负责。'),
    points: l(['Up to four cheques', 'Maintenance paid by the owner', 'Available now'], ['حتى أربعة شيكات', 'الصيانة على المالك', 'متاحة الآن'], ['До четырёх чеков', 'Обслуживание оплачивает владелец', 'Свободна сейчас'], ['最多四张支票', '业主承担维修', '现在可入住']),
  },
  {
    ref: 'MR-108', kind: 'rent', area: 'marina', bedrooms: 2, bathrooms: 3, sqft: 1310, price: 175_000, serviceCharge: 0, parking: 1, photo: 'bedroom',
    title: w('Two bedrooms on the marina walk', 'غرفتا نوم على ممشى المارينا', 'Две спальни на набережной марины', '两房，码头步道旁'),
    lead: w('Quiet side of the building, away from the restaurants. Unfurnished, repainted before every new tenant.', 'الجهة الهادئة من المبنى بعيدًا عن المطاعم. غير مفروشة ويُعاد طلاؤها قبل كل مستأجر.', 'Тихая сторона дома, вдали от ресторанов. Без мебели, перед заездом красят заново.', '在楼的安静一侧，远离餐厅。不带家具，每位新租客入住前重新粉刷。'),
    points: l(['Two cheques', 'Freshly painted', 'Tram stop in five minutes'], ['شيكان', 'مطلية حديثًا', 'محطة الترام على بُعد خمس دقائق'], ['Два чека', 'Свежая покраска', 'Трамвай в пяти минутах'], ['两张支票', '新近粉刷', '五分钟到电车站']),
  },
  {
    ref: 'MR-109', kind: 'rent', area: 'palm', bedrooms: 0, bathrooms: 1, sqft: 510, price: 98_000, serviceCharge: 0, parking: 1, photo: 'studio',
    title: w('Studio with beach access', 'استوديو مع مدخل إلى الشاطئ', 'Студия с выходом на пляж', '开间，可直达沙滩'),
    lead: w('One bright room with a separate kitchen. Beach, pool and gym are included in the rent.', 'غرفة مشرقة ومطبخ منفصل. الشاطئ والمسبح والصالة الرياضية ضمن الإيجار.', 'Светлая комната и отдельная кухня. Пляж, бассейн и спортзал входят в аренду.', '一间明亮的大开间，独立厨房。租金已含沙滩、泳池和健身房。'),
    points: l(['Beach and pool included', 'Separate kitchen', 'Available from February'], ['الشاطئ والمسبح ضمن الإيجار', 'مطبخ منفصل', 'متاح من فبراير'], ['Пляж и бассейн включены', 'Отдельная кухня', 'Свободна с февраля'], ['含沙滩和泳池', '独立厨房', '二月起可入住']),
  },
  {
    ref: 'MR-110', kind: 'commercial', area: 'business_bay', bedrooms: null, bathrooms: 2, sqft: 2200, price: 4_180_000, serviceCharge: 19, parking: 4, photo: 'office',
    title: w('Fitted office for twenty people', 'مكتب مجهز لعشرين شخصًا', 'Готовый офис на двадцать человек', '精装办公室，可坐二十人'),
    lead: w('Two meeting rooms, a pantry and the cabling already in place. A team can start work the week after the transfer.', 'غرفتا اجتماعات ومطبخ صغير وتمديدات جاهزة. يمكن للفريق بدء العمل في الأسبوع التالي لنقل الملكية.', 'Две переговорные, кухня и готовая сеть. Команда может начать работу через неделю после сделки.', '有两间会议室和茶水间，网络布线已完成。过户后一周团队就能开工。'),
    points: l(['Two meeting rooms', 'Four parking bays', 'Cabling in place'], ['غرفتا اجتماعات', 'أربعة مواقف', 'التمديدات جاهزة'], ['Две переговорные', 'Четыре парковочных места', 'Кабели проложены'], ['两间会议室', '四个车位', '布线已完成']),
  },
];

/** The areas, as the sample listings name them. */
export const SAMPLE_AREAS: Readonly<Record<SampleListing['area'], Words>> = {
  business_bay: w('Business Bay', 'الخليج التجاري', 'Бизнес-Бей', '商业湾'),
  downtown: w('Downtown Dubai', 'وسط مدينة دبي', 'Даунтаун Дубай', '迪拜市中心'),
  marina: w('Dubai Marina', 'دبي مارينا', 'Дубай Марина', '迪拜码头'),
  jlt: w('Jumeirah Lake Towers', 'أبراج بحيرات جميرا', 'Джумейра Лейк Тауэрс', '朱美拉湖塔'),
  jvc: w('Jumeirah Village Circle', 'قرية جميرا الدائرية', 'Джумейра Вилладж Серкл', '朱美拉环形村'),
  creek_harbour: w('Dubai Creek Harbour', 'ميناء خور دبي', 'Дубай Крик Харбор', '迪拜云溪港'),
  palm: w('Palm Jumeirah', 'نخلة جميرا', 'Пальма Джумейра', '棕榈岛'),
  arabian_ranches: w('Arabian Ranches', 'المرابع العربية', 'Арабиан Ранчес', '阿拉伯牧场'),
};
