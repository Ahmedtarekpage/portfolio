/* Everything the three deep-dive pages do — /product, /educator and /full,
   which are one file, journey.html, showing a different slice of the same
   content.

   It has no build step and no framework: the résumé data lives in this file
   as plain objects, the cards are generated from it, and the rest is scroll
   reveals, count-ups, the lightbox and the tab bar's active state. The
   editable words and pictures are not here — cms.js paints those over the
   page once it has fetched them.

   Sections below, in order: the translation layer (now English-only), the
   content data, rendering, and then the behaviours. */

/* =========================================================
   i18n — language + translation layer
   ========================================================= */
// The journey pages are English only. The Arabic strings below are kept so
// the t() call sites stay intact, but nothing switches to them any more —
// and a language stored before the toggle was removed is cleared, so no one
// is left holding a page they cannot read their way out of.
const LANG = "en";
try { localStorage.removeItem("lang"); } catch (e) {}

// Arabic translations for dynamic (card/skill) strings.
// t() returns the Arabic value in AR mode, else the original English key.
const AR = {
  // --- places ---
  "Remote · Part-Time": "عن بُعد · دوام جزئي",
  "Estonia · Remote": "إستونيا · عن بُعد",
  "UAE · Remote": "الإمارات · عن بُعد",
  "Dubai, UAE · Hybrid": "دبي، الإمارات · هجين",
  "Cairo, Egypt · Hybrid": "القاهرة، مصر · هجين",
  "Saudi Arabia · Remote": "السعودية · عن بُعد",
  "Nagoya, Japan": "ناغويا، اليابان",
  "Udacity · DECI (Egypt Gov)": "يوداسيتي · DECI (حكومة مصر)",
  "Dubai, UAE": "دبي، الإمارات",
  "Alexandria, Egypt": "الإسكندرية، مصر",
  "Global · Remote": "عالمي · عن بُعد",
  "Worldwide · Remote": "حول العالم · عن بُعد",
  "USA · Remote": "الولايات المتحدة · عن بُعد",
  // --- roles ---
  "AI Product Manager": "مدير منتج ذكاء اصطناعي",
  "Product Manager": "مدير منتج",
  "Product Lead (side project)": "قائد منتج (مشروع جانبي)",
  "Dubai, UAE · Hybrid (company HQ: Estonia)": "دبي، الإمارات · هجين (مقر الشركة: إستونيا)",
  "Dubai, UAE · Remote": "دبي، الإمارات · عن بُعد",
  "Saudi Arabia · Remote": "السعودية · عن بُعد",
  "Online · Part-time": "أونلاين · دوام جزئي",
  "Alpha M Educational and Sporting Services": "Alpha M Educational and Sporting Services",
  "Founder & AI Product Lead": "مؤسس وقائد منتج ذكاء اصطناعي",
  "Python Developer & Product Consultant": "مطوّر بايثون ومستشار منتج",
  "Associate Product Manager": "مدير منتج مساعد",
  "Contestant — 1st Place, RoboCup Junior Egypt": "متسابق — المركز الأول، روبوكب جونيور مصر",
  "STEAM Session Lead": "قائد جلسات STEAM",
  "STEAM & Robotics Instructor": "مدرّس STEAM والروبوتيات",
  "ICT & Robotics Instructor": "مدرّس تقنية المعلومات والروبوتيات",
  "Super Tutor & Python Instructor": "معلّم متميّز ومدرّس بايثون",
  "EdTech Software Engineer & STEAM Instructor": "مهندس برمجيات تعليمية ومدرّس STEAM",
  "Senior Software Engineer → Product Manager": "مهندس برمجيات أول ← مدير منتج",
  "Joined as a senior software engineer; progressed into product management.":
    "بدأت كمهندس برمجيات أول، ثم تطوّرت إلى إدارة المنتجات.",
  "Python Developer — SaaS": "مطوّر بايثون — SaaS",
  "Junior Python Developer": "مطوّر بايثون مبتدئ",
  "Senior Python Developer": "مطوّر بايثون أول",
  // --- kinds ---
  "AI EdTech Platform": "منصة تعليم بالذكاء الاصطناعي",
  "Video-Security SaaS": "SaaS لأمن الفيديو",
  "AI Education & Robotics": "تعليم بالذكاء الاصطناعي وروبوتيات",
  "B2B Travel Platform": "منصة سفر B2B",
  "B2C Events App (iOS/Android)": "تطبيق فعاليات B2C (iOS/Android)",
  "GovTech · Confidential": "تقنية حكومية · سرّي",
  "🏆 Robotics Champion": "🏆 بطل روبوتيات",
  "National STEAM Program": "برنامج STEAM وطني",
  "Robotics · Top Schools": "روبوتيات · مدارس مرموقة",
  "Makerspace · Roots": "ميكرسبيس · البدايات",
  "Tutoring at Scale": "تدريس واسع النطاق",
  "Top 3% Worldwide": "أفضل 3% عالميًا",
  "Automation Product": "منتج أتمتة",
  "Data Engineering": "هندسة بيانات",
  // --- what (summaries) ---
  "An AI-powered tutoring platform that gives students on-demand, personalized learning — built with Claude and a single engineer to prove that AI-augmented teams can ship a full product.":
    "منصة تدريس مدعومة بالذكاء الاصطناعي تمنح الطلاب تعلّمًا مخصّصًا عند الطلب — بُنيت باستخدام Claude ومهندس واحد لإثبات أن الفرق المعزّزة بالذكاء الاصطناعي قادرة على إطلاق منتج متكامل.",
  "A platform that protects video content with encryption — including live-stream protection — and helps creators publish on schedule.":
    "منصة تحمي محتوى الفيديو بالتشفير — بما في ذلك حماية البث المباشر — وتساعد صنّاع المحتوى على النشر في الوقت المحدد.",
  "A portfolio of B2B/B2C digital products — AI education platforms, e-commerce, mobile apps and VR — delivered for international clients at Top Rated Plus (Upwork top 3%).":
    "محفظة من المنتجات الرقمية B2B/B2C — منصات تعليم بالذكاء الاصطناعي وتجارة إلكترونية وتطبيقات وواقع افتراضي — سُلّمت لعملاء دوليين بتصنيف Top Rated Plus (أفضل 3% على Upwork).",
  "A B2B Islamic tourism platform managing VIP travel experiences through a cloud-based dynamic dashboard.":
    "منصة سياحة إسلامية B2B تدير تجارب سفر لكبار الشخصيات عبر لوحة تحكم سحابية ديناميكية.",
  "A B2C arts & culture events platform — iOS/Android apps plus an admin dashboard — connecting audiences with organizers and artists.":
    "منصة فعاليات فنية وثقافية B2C — تطبيقات iOS/Android مع لوحة تحكم إدارية — تربط الجمهور بالمنظّمين والفنانين.",
  "A confidential government project for Saudi Arabia — a custom web application built around Matterport 3D-capture technology, delivered under strict compliance requirements. Details are protected under NDA.":
    "مشروع حكومي سرّي للسعودية — تطبيق ويب مخصّص مبني حول تقنية Matterport للتصوير ثلاثي الأبعاد، سُلّم وفق متطلبات امتثال صارمة. التفاصيل محمية باتفاقية عدم إفصاح.",
  "Where it all began. Designed and programmed autonomous robots that took 1st place at RoboCup Junior Egypt — then represented Egypt at the international finals in Nagoya, Japan.":
    "حيث بدأ كل شيء. صمّمت وبرمجت روبوتات ذاتية القيادة حصلت على المركز الأول في روبوكب جونيور مصر — ثم مثّلت مصر في النهائيات الدولية في ناغويا، اليابان.",
  "A national initiative with the Egyptian government teaching Computer Fundamentals, AI and Python to students at scale.":
    "مبادرة وطنية مع الحكومة المصرية لتدريس أساسيات الحاسب والذكاء الاصطناعي وبايثون للطلاب على نطاق واسع.",
  "Taught robotics and programming to teenagers in Dubai's top-tier schools — American School of Dubai (ASD), JESS and Kings' Schools.":
    "درّست الروبوتيات والبرمجة للمراهقين في أرقى مدارس دبي — المدرسة الأمريكية بدبي (ASD) وJESS ومدارس Kings'.",
  "The foundation years — teaching ICT and science through inquiry-based, hands-on STEAM: Python, robotics, electronics and AI in a makerspace setting.":
    "سنوات التأسيس — تدريس تقنية المعلومات والعلوم عبر تعلّم استقصائي عملي في STEAM: بايثون وروبوتيات وإلكترونيات وذكاء اصطناعي داخل بيئة ميكرسبيس.",
  "Independent teaching across leading platforms — 1,000+ tutoring hours on Preply, 650+ students on almentor, and LEGO robotics coaching for WRO competitions.":
    "تدريس مستقل عبر منصات رائدة — أكثر من 1000 ساعة تدريس على Preply، و650+ طالبًا على almentor، وتدريب روبوتيات LEGO لمسابقات WRO.",
  "Built and delivered AI-integrated EdTech projects for global clients — leading development teams to ship scalable, custom learning solutions and automation tools.":
    "بنيت وسلّمت مشاريع تعليمية مدمجة بالذكاء الاصطناعي لعملاء حول العالم — بقيادة فرق تطوير لإطلاق حلول تعلّم مخصّصة وقابلة للتوسّع وأدوات أتمتة.",
  "Started as a senior software engineer building AI-integrated EdTech products for global clients, then grew into a product manager role — owning roadmaps and leading development teams to ship scalable, custom learning solutions and automation tools.":
    "بدأت كمهندس برمجيات أول أبني منتجات تعليمية مدمجة بالذكاء الاصطناعي لعملاء حول العالم، ثم تطوّرت إلى دور مدير منتج — أمتلك خرائط الطريق وأقود فرق التطوير لإطلاق حلول تعلّم مخصّصة وقابلة للتوسّع وأدوات أتمتة.",
  "Built 'Linker' — a Python SaaS tool that automatically applies to LinkedIn job postings, streamlining the job-search workflow end to end.":
    "بنيت 'Linker' — أداة SaaS بلغة بايثون تتقدّم تلقائيًا لوظائف LinkedIn، وتبسّط رحلة البحث عن عمل من البداية للنهاية.",
  "Built a real-estate data product scraping U.S. state listings, then cleaning and structuring the data into usable, accurate datasets.":
    "بنيت منتج بيانات عقاري يجمع قوائم الولايات الأمريكية، ثم ينظّف البيانات ويهيكلها في مجموعات دقيقة قابلة للاستخدام.",
  // --- built bullets ---
  "Took the platform from concept to launch — product vision, roadmap, and go-to-market.":
    "قدت المنصة من الفكرة إلى الإطلاق — رؤية المنتج وخارطة الطريق واستراتيجية الطرح.",
  "Designed and optimized the AI-engine pipeline powering the tutoring experience.":
    "صمّمت وحسّنت مسار محرّك الذكاء الاصطناعي المشغّل لتجربة التدريس.",
  "Defined the KPIs and growth loops driving post-launch scaling.":
    "حدّدت مؤشرات الأداء وحلقات النمو التي تقود التوسّع بعد الإطلاق.",
  "Shipped encrypted data protection for live-stream content, end-to-end validated with QA.":
    "أطلقت حماية بيانات مشفّرة لمحتوى البث المباشر، تم التحقق منها كاملةً مع فريق الجودة.",
  "Led a delay-prevention feature that predicts optimal upload times for on-time availability.":
    "قدت ميزة لمنع التأخير تتنبأ بأفضل أوقات الرفع لضمان التوفّر في الموعد.",
  "Turned user research into analytics feature specs, managing the backlog in Jira.":
    "حوّلت أبحاث المستخدمين إلى مواصفات ميزات تحليلية، مع إدارة قائمة المهام في Jira.",
  "Owned product roadmaps for AI-driven educational robotics products.":
    "امتلكت خرائط طريق المنتجات لمنتجات الروبوتيات التعليمية المدفوعة بالذكاء الاصطناعي.",
  "Ran discovery & stakeholder management for clients across 6 countries.":
    "أدرت الاكتشاف وإدارة أصحاب المصلحة لعملاء في 6 دول.",
  "Established a product-first model with flexible pricing for 50+ enterprise clients.":
    "أسّست نموذجًا يركّز على المنتج بتسعير مرن لأكثر من 50 عميلًا مؤسسيًا.",
  "Owned product vision & strategy for the VIP experience management system.":
    "امتلكت رؤية واستراتيجية المنتج لنظام إدارة تجارب كبار الشخصيات.",
  "Delivered an integrated booking system and real-time availability + CMS features.":
    "سلّمت نظام حجز متكامل وميزات توفّر لحظي ونظام إدارة محتوى.",
  "Aligned engineering, design and business teams around one roadmap.":
    "وحّدت فرق الهندسة والتصميم والأعمال حول خارطة طريق واحدة.",
  "Owned the full lifecycle from discovery through launch and iteration.":
    "امتلكت دورة الحياة الكاملة من الاكتشاف حتى الإطلاق والتحسين.",
  "Ran user research & market analysis to define and prioritize the roadmap.":
    "أجريت أبحاث المستخدمين وتحليل السوق لتحديد وترتيب أولويات خارطة الطريق.",
  "Led a cross-functional team of 8 over a 12-month cycle.":
    "قدت فريقًا متعدّد التخصصات من 8 أفراد على مدى 12 شهرًا.",
  "Managed the project from proposal to delivery under strict compliance requirements.":
    "أدرت المشروع من العرض حتى التسليم وفق متطلبات امتثال صارمة.",
  "Led Matterport integration via a custom web app that improved usability.":
    "قدت دمج Matterport عبر تطبيق ويب مخصّص حسّن سهولة الاستخدام.",
  "Designed team-management pipelines and tracked delivery in Jira.":
    "صمّمت مسارات إدارة الفريق وتتبّعت التسليم في Jira.",
  "Optimized decision-making algorithms for autonomous task execution.":
    "حسّنت خوارزميات اتخاذ القرار لتنفيذ المهام ذاتيًا.",
  "Competed on the world stage at the RoboCup international finals.":
    "تنافست على المسرح العالمي في نهائيات روبوكب الدولية.",
  "Delivered 100+ virtual STEAM lessons to 3,000+ students over 3 years.":
    "قدّمت أكثر من 100 درس STEAM افتراضي لأكثر من 3000 طالب خلال 3 سنوات.",
  "Designed hands-on coding & electronics projects — +30% engagement.":
    "صمّمت مشاريع برمجة وإلكترونيات عملية — +30% تفاعل.",
  "Ran weekly assessments with feedback — +20% student performance.":
    "أجريت تقييمات أسبوعية مع تغذية راجعة — +20% أداء الطلاب.",
  "Built interactive, project-based robotics modules — +40% engagement.":
    "بنيت وحدات روبوتيات تفاعلية قائمة على المشاريع — +40% تفاعل.",
  "Introduced students to real robotics-engineering concepts.":
    "عرّفت الطلاب على مفاهيم هندسة الروبوتيات الحقيقية.",
  "Ran makerspace activities with microcontrollers, sensors and automation.":
    "أدرت أنشطة ميكرسبيس بالمتحكّمات والحسّاسات والأتمتة.",
  "Won 1st place in Best Designs at robotics competitions.":
    "فزت بالمركز الأول لأفضل التصاميم في مسابقات الروبوتيات.",
  "Represented the team internationally in Nagoya, Japan.":
    "مثّلت الفريق دوليًا في ناغويا، اليابان.",
  "Delivered 1,000+ hours of Python, AI & robotics tutoring (95% satisfaction).":
    "قدّمت أكثر من 1000 ساعة تدريس في بايثون والذكاء الاصطناعي والروبوتيات (رضا 95%).",
  "Taught 650+ students on almentor — +25% retention & completion.":
    "درّست أكثر من 650 طالبًا على almentor — +25% في البقاء والإتمام.",
  "Coached LEGO Mindstorms teams for World Robot Olympiad (WRO).":
    "درّبت فرق LEGO Mindstorms لأولمبياد الروبوت العالمي (WRO).",
  "Managed AI-integrated EdTech projects, leading dev teams to delivery.":
    "أدرت مشاريع تعليمية مدمجة بالذكاء الاصطناعي، بقيادة فرق التطوير حتى التسليم.",
  "Delivered custom e-learning platforms and automation tools.":
    "سلّمت منصات تعلّم إلكتروني مخصّصة وأدوات أتمتة.",
  "Earned $80K+ in freelance revenue at Top 3% worldwide standing.":
    "حقّقت أكثر من 80 ألف دولار كإيرادات عمل حر ضمن أفضل 3% عالميًا.",
  "Developed the Linker automation product in Python.":
    "طوّرت منتج الأتمتة Linker بلغة بايثون.",
  "Drove a 40% increase in job-application efficiency.":
    "حقّقت زيادة 40% في كفاءة التقديم على الوظائف.",
  "Designed a scraping pipeline for U.S. real-estate data.":
    "صمّمت مسار جمع بيانات للعقارات الأمريكية.",
  "Cleaned and formatted data into Google Sheets for reliable analysis.":
    "نظّفت البيانات ونسّقتها في Google Sheets لتحليل موثوق.",
  // --- impact chips ---
  "Concept → Launch": "من الفكرة إلى الإطلاق",
  "Built with Claude": "بُني باستخدام Claude",
  "AI-augmented team": "فريق معزّز بالذكاء الاصطناعي",
  "Live-stream encryption": "تشفير البث المباشر",
  "Delay-prevention": "منع التأخير",
  "Analytics": "تحليلات",
  "10,000+ users": "+10,000 مستخدم",
  "+40% YoY revenue": "+40% إيرادات سنويًا",
  "95% satisfaction": "رضا 95%",
  "+60% retention": "+60% احتفاظ",
  "+40% booking efficiency": "+40% كفاءة الحجز",
  "+35% engagement": "+35% تفاعل",
  "50+ partners": "+50 شريك",
  "+30% acquisition": "+30% اكتساب",
  "+45% conversions": "+45% تحويلات",
  "99.5% uptime": "99.5% تشغيل",
  "200+ organizers": "+200 منظّم",
  "Saudi Government": "الحكومة السعودية",
  "Matterport integration": "دمج Matterport",
  "Custom web app": "تطبيق ويب مخصّص",
  "🥇 1st Place — Egypt": "🥇 المركز الأول — مصر",
  "🌏 International finals — Japan": "🌏 النهائيات الدولية — اليابان",
  "3,000+ students": "+3,000 طالب",
  "100+ lessons": "+100 درس",
  "+30% engagement": "+30% تفاعل",
  "ASD · JESS · Kings'": "ASD · JESS · Kings'",
  "+40% engagement": "+40% تفاعل",
  "🥇 Best Design award": "🥇 جائزة أفضل تصميم",
  "Makerspace": "ميكرسبيس",
  "Hybrid teaching": "تدريس هجين",
  "1,000+ hours": "+1,000 ساعة",
  "650+ students": "+650 طالب",
  "$80K+ delivered": "+80 ألف دولار",
  "Top 3% globally": "أفضل 3% عالميًا",
  "Led dev teams": "قيادة فرق التطوير",
  "+40% efficiency": "+40% كفاءة",
  "Python SaaS": "بايثون SaaS",
  "Data pipelines": "مسارات بيانات",
  "Web scraping": "جمع بيانات الويب",
  // --- link labels ---
  "Visit Ashrhly": "زيارة Ashrhly",
  "Visit Inkrypt Videos": "زيارة Inkrypt Videos",
  "Watch overview": "شاهد النظرة العامة",
  "Watch RoboCup video": "شاهد فيديو روبوكب",
  "View course": "عرض الدورة",
  "In line with child-safeguarding policy, student & classroom photos are not shown.":
    "التزامًا بسياسة حماية الطفل، لا يتم عرض صور الطلاب أو الفصول الدراسية.",
  "Visit Sakeenah Tours": "زيارة Sakeenah Tours",
  "App Store": "App Store",
  "LinkedIn": "LinkedIn",
  // --- skill category titles ---
  "Product Management": "إدارة المنتجات",
  "AI & Emerging Tech": "الذكاء الاصطناعي والتقنيات الناشئة",
  "STEAM Education & Pedagogy": "تعليم STEAM وطرق التدريس",
  "Programming & Physical Computing": "البرمجة والحوسبة الفيزيائية",
  "Engineering & Data": "الهندسة والبيانات",
  "Methodologies & Tools": "المنهجيات والأدوات",
  // --- misc ---
  "What I did": "ما قمت به",
  "Under NDA": "تحت اتفاقية عدم إفصاح",
};
const t = (s) => (LANG === "ar" ? AR[s] || s : s);

// Static (HTML) translations, keyed by data-i18n attribute. Values may contain markup.
const STATIC = {
  en: {
    "nav.story": "Story", "nav.journey": "Journey", "nav.products": "Products",
    "nav.skills": "Skills", "nav.contact": "Contact",
    "nav.cta": "Book a free consultation",
    "nav.platform": "Platform", "nav.help": "How I can help",
    "nav.mystory": "My story", "nav.myjourney": "My journey",
    "nav.jpm": "Product Manager",
    "hero.eyebrow": "PRODUCT MANAGER · EDUCATOR · ENGINEER",
    "hero.name": "Ahmed", "hero.surname": "Tarek",
    "hero.sub": "Product Manager in Dubai with 7+ years owning consumer, B2B and government products end to end. Led a team of 11 on a Saudi government digitization programme, and grew GoBachaloria to 380 students and 38 paying (10%) in 21 days, with zero ad spend. Before product, ten years teaching STEAM, robotics and computer science to 3,000+ students.",
    "hero.btnPrimary": "Read my story", "hero.btnGhost": "Get in touch",
    "persona.label": "What are you hiring for? Jump straight to it →",
    "persona.pm": "Product Manager", "persona.pmSub": "AI · SaaS · B2B/B2C",
    "persona.edu": "Educator / STEAM", "persona.eduSub": "Robotics · CS · Curriculum",
    "hero.stat1": "Years in tech & education", "hero.stat2": "Students taught",
    "hero.stat3": "Product users reached", "hero.stat4": "Top-rated globally",
    "hero.badge": "Open to work", "hero.scroll": "Scroll",
    "story.index": "01 · THE STORY",
    "story.title": "One journey,<br /><span class=\"grad\">three chapters.</span>",
    "story.lead": "I started out teaching children to build robots and write their first lines of code. To teach it well, I had to <strong>build it myself</strong> — so I became an engineer. Today I'm an <strong>AI Product Manager</strong>: I <strong>build products with AI</strong> — from full websites to <strong>SaaS platforms</strong> — <strong>lead cross-functional teams</strong> end-to-end, and have delivered for <strong>government clients, including products for the Saudi government</strong>. Educator, engineer, product leader — one throughline: <strong>making technology create real impact for real people.</strong>",
    "story.c1label": "Chapter One", "story.c1h": "The Educator",
    "story.c1p": "10 years of STEAM & CS teaching, 3,000+ students, RoboCup champion. Where the curiosity started.",
    "story.c2label": "Chapter Two", "story.c2h": "The Builder",
    "story.c2p": "Python, automation and EdTech engineering — Top 3% globally on Upwork, $80K+ delivered.",
    "story.c3label": "Chapter Three", "story.c3h": "The Product Manager",
    "story.c3p": "Leading AI-powered platforms from zero to launch, aligning engineering, design & ops.",
    "edu.index": "CHAPTER ONE", "edu.title": "The Educator",
    "edu.lead": "Before I built products, I built <strong>curiosity</strong>. A decade teaching STEAM, robotics and code across the UAE, USA, Saudi Arabia and Egypt — and a RoboCup title that started it all.",
    "build.index": "CHAPTER TWO", "build.title": "The Builder",
    "build.lead": "To teach technology well, I learned to <strong>build it</strong> — Python automation, data tooling and EdTech platforms, delivered to clients worldwide at the top of the field.",
    "work.index": "CHAPTER THREE", "work.title": "The Product Manager",
    "work.lead": "Today I lead products end-to-end. Not a list of job titles — the actual products I built, the problem each solved, and where you can go see them for yourself.",
    "skills.index": "04 · TOOLKIT", "skills.title": "Skills & toolkit",
    "contact.index": "05 · CONTACT",
    "contact.title": "Let's build<br /><span class=\"grad\">something great.</span>",
    "contact.sub": "Open to <strong>Product Manager</strong>, <strong>AI Product</strong> and <strong>STEAM / EdTech leadership</strong> roles. Based in Dubai, working globally.",
    "form.name": "Your name", "form.email": "Your email",
    "form.company": "Company / role (optional)", "form.message": "What role or project do you have in mind?",
    "form.submit": "Send message", "contact.email": "Email", "contact.phone": "Phone", "contact.linkedin": "LinkedIn",
    "cta.book": "📅 Book a call", "cta.cv": "⬇ Download CV",
    "views.full": "Full story", "views.product": "Product", "views.educator": "Educator",
    "footer.copy": "© 2026 Ahmed Tarek",
    "footer.idea": "Website design idea by Eiad Tarek",
    "cookie.text": "This site uses privacy-friendly analytics (Google Analytics & Microsoft Clarity) to understand how visitors engage. Nothing loads until you choose.",
    "cookie.decline": "Decline", "cookie.accept": "Accept",
  },
  ar: {
    "nav.story": "القصة", "nav.journey": "الرحلة", "nav.products": "المنتجات",
    "nav.skills": "المهارات", "nav.contact": "تواصل",
    "nav.cta": "احجز استشارة مجانية",
    "nav.platform": "المنصة", "nav.help": "كيف أساعدك",
    "nav.mystory": "قصتي", "nav.myjourney": "رحلتي",
    "nav.jpm": "مدير المنتج",
    "hero.eyebrow": "مدير منتج · مُعلّم · مهندس",
    "hero.name": "أحمد", "hero.surname": "طارق",
    "hero.sub": "مدير منتج في دبي بخبرة 7+ سنوات في منتجات B2C وB2B وحكومية من البداية للنهاية. قدت فريقًا من 11 شخصًا في برنامج رقمنة حكومي سعودي، ووصلت GoBachaloria إلى 380 طالبًا و38 مشتركًا مدفوعًا (10%) في 21 يومًا بدون أي إعلانات. قبل المنتج: عشر سنوات تدريس STEAM والروبوتات والبرمجة لأكثر من 3000 طالب.",
    "hero.btnPrimary": "اقرأ قصتي", "hero.btnGhost": "تواصل معي",
    "persona.label": "عمّن تبحث للتوظيف؟ انتقل مباشرةً →",
    "persona.pm": "مدير منتج", "persona.pmSub": "ذكاء اصطناعي · SaaS · B2B/B2C",
    "persona.edu": "مُعلّم / STEAM", "persona.eduSub": "روبوتيات · علوم حاسب · مناهج",
    "hero.stat1": "سنوات في التقنية والتعليم", "hero.stat2": "طالب تم تدريسهم",
    "hero.stat3": "مستخدم وصلت إليهم المنتجات", "hero.stat4": "الأعلى تقييمًا عالميًا",
    "hero.badge": "متاح للعمل", "hero.scroll": "مرّر",
    "story.index": "01 · القصة",
    "story.title": "رحلة واحدة،<br /><span class=\"grad\">ثلاثة فصول.</span>",
    "story.lead": "بدأت بتعليم الأطفال بناء الروبوتات وكتابة أولى أسطر الكود. ولأعلّمه جيّدًا كان عليّ أن <strong>أبنيه بنفسي</strong> — فأصبحت مهندسًا. واليوم أنا <strong>مدير منتج ذكاء اصطناعي</strong>: <strong>أبني المنتجات بالذكاء الاصطناعي</strong> — من مواقع ويب متكاملة إلى <strong>منصات SaaS</strong> — و<strong>أقود فرقًا متعددة التخصصات</strong> من البداية للنهاية، وسلّمت مشاريع <strong>لجهات حكومية، من بينها منتجات للحكومة السعودية</strong>. مُعلّم، مهندس، قائد منتج — خيط واحد: <strong>جعل التقنية تُحدث أثرًا حقيقيًا في حياة الناس.</strong>",
    "story.c1label": "الفصل الأول", "story.c1h": "المُعلّم",
    "story.c1p": "عشر سنوات في تدريس STEAM وعلوم الحاسب، أكثر من 3000 طالب، وبطل روبوكب. من هنا بدأ الفضول.",
    "story.c2label": "الفصل الثاني", "story.c2h": "المُهندس",
    "story.c2p": "بايثون وأتمتة وهندسة تعليم تقني — ضمن أفضل 3% عالميًا على Upwork، وأكثر من 80 ألف دولار منجزة.",
    "story.c3label": "الفصل الثالث", "story.c3h": "مدير المنتج",
    "story.c3p": "قيادة منصات مدعومة بالذكاء الاصطناعي من الصفر حتى الإطلاق، مع توحيد فرق الهندسة والتصميم والعمليات.",
    "edu.index": "الفصل الأول", "edu.title": "المُعلّم",
    "edu.lead": "قبل أن أبني المنتجات، بنيت <strong>الفضول</strong>. عقد من تدريس STEAM والروبوتيات والبرمجة عبر الإمارات وأمريكا والسعودية ومصر — ولقب روبوكب الذي بدأ كل شيء.",
    "build.index": "الفصل الثاني", "build.title": "المُهندس",
    "build.lead": "لأعلّم التقنية جيّدًا، تعلّمت أن <strong>أبنيها</strong> — أتمتة بايثون وأدوات بيانات ومنصات تعليم تقني، سُلّمت لعملاء حول العالم في قمة المجال.",
    "work.index": "الفصل الثالث", "work.title": "مدير المنتج",
    "work.lead": "اليوم أقود المنتجات من البداية للنهاية. ليست قائمة مسمّيات وظيفية — بل المنتجات الحقيقية التي بنيتها، والمشكلة التي حلّها كلٌّ منها، وأين يمكنك رؤيتها بنفسك.",
    "skills.index": "04 · الأدوات", "skills.title": "المهارات والأدوات",
    "contact.index": "05 · تواصل",
    "contact.title": "لنبنِ<br /><span class=\"grad\">شيئًا عظيمًا.</span>",
    "contact.sub": "متاح لأدوار <strong>مدير منتج</strong> و<strong>منتجات الذكاء الاصطناعي</strong> و<strong>قيادة STEAM / التعليم التقني</strong>. مقيم في دبي، وأعمل عالميًا.",
    "form.name": "اسمك", "form.email": "بريدك الإلكتروني",
    "form.company": "الشركة / المنصب (اختياري)", "form.message": "ما الدور أو المشروع الذي تفكّر فيه؟",
    "form.submit": "إرسال الرسالة", "contact.email": "البريد", "contact.phone": "الهاتف", "contact.linkedin": "لينكدإن",
    "cta.book": "📅 احجز مكالمة", "cta.cv": "⬇ تحميل السيرة الذاتية",
    "views.full": "القصة الكاملة", "views.product": "المنتجات", "views.educator": "التعليم",
    "footer.copy": "© 2026 أحمد طارق",
    "footer.idea": "فكرة تصميم الموقع من إياد طارق",
    "cookie.text": "يستخدم هذا الموقع تحليلات محترمة للخصوصية (Google Analytics وMicrosoft Clarity) لفهم كيفية تفاعل الزوّار. لا يتم تحميل أي شيء حتى تختار.",
    "cookie.decline": "رفض", "cookie.accept": "قبول",
  },
};

/* =========================================================
   DATA (from resume)
   ========================================================= */
// Each product: what it is, my role, what I actually built, the impact, and a live link.
// `link.url = null` renders a disabled "Link coming soon" chip — fill these in.
const JOBS = [
  {
    date: "Aug 2025 — Oct 2026",
    place: "Dubai, UAE",
    role: "Product Manager (Full-time)",
    company: "GoBachaloria",
    kind: "AI learning platform",
    what: "AI learning platform (gobachaloria.com) for Egypt's new national secondary-school track: student app on Android and iOS, a website, a teacher app and dashboard, an owner dashboard and an AI video generator. Launched Nov 2025.",
    built: [
      "Owned product strategy, roadmap and delivery from zero across five surfaces: student app (Android and iOS), website, teacher app and dashboard, owner dashboard, plus an AI video generator.",
      "380 registered students, 38 (10%) on paid monthly subscriptions, in 21 days, with zero ad spend; all acquisition through SEO and GEO (AI-search optimisation).",
      "Ran weekly interviews with students and teachers and turned them into a prioritised backlog; shipped weekly releases through Claude-assisted development.",
      "Built an AI operations system of 22 specialised Claude agents that reads live platform data and drafts daily priorities, lowering operating cost.",
    ],
    impact: ["380 students in 21 days", "38 paying (10%)", "$0 ad spend"],
    tags: ["AI", "EdTech", "Android", "iOS", "Web", "Dashboards", "SEO / GEO"],
    images: ["assets/gb-apps.jpg", "assets/gb-teacher.jpg", "assets/gb-web-dashboard.jpg", "assets/uw-gobachaloria-1.jpg", "assets/uw-gobachaloria-2.jpg", "assets/uw-gobachaloria-3.jpg", "assets/uw-gobachaloria-4.jpg", "assets/uw-gobachaloria-5.jpg"],
    caps: ["Solution · students: one app on Android and iOS", "Solution · teachers: their whole day in one app", "Solution · growth and operations: website + owner dashboard", "Result: 380 students, 10% paying, $0 ads", "How I thought: win search, not buy ads", "Feature: live classes, recorded lessons, teacher's book", "Feature: homework corrected by the teacher", "Retention: leaderboard and parent reel"],
    pts: {
      problem: "Egypt launched a new national secondary-school track. Students and teachers had nothing built for it, and there was no ad budget.",
      think: "Listen every week to students and teachers. Win search (SEO and GEO) instead of buying ads. One platform, a surface for every role.",
      solution: "Student app on Android and iOS, website, teacher app, owner dashboard and AI video generator: 380 students, 10% paying, in 21 days.",
    },
    links: [{ url: "https://gobachaloria.com", label: "Visit GoBachaloria" }],
  },
  {
    date: "Jun 2025 — Oct 2025",
    place: "Remote · Side project",
    role: "Product Lead (side project)",
    company: "Ashrhly.com",
    notOnCv: true, // not on the CV: hidden on /product, kept on /full
    kind: "AI tutoring MVP",
    what: "Adaptive bilingual (EN/AR) AI tutor for pre-university students: re-explains in a different format when a student is stuck and auto-generates quizzes and exams. Built with Claude; pitching at Web Summit Qatar.",
    built: [
      "Built the MVP with Claude and an AI-augmented lean product approach.",
    ],
    impact: ["Bilingual EN/AR", "Quizzes and exams generated"],
    tags: ["AI", "EdTech", "Claude"],
    video: { id: "Cy3XR6rtmSs", poster: "assets/ashrhly-video-poster.jpg" },
    links: [{ url: "https://ashrhly.com", label: "Visit Ashrhly" }],
    featured: true,
  },
  {
    date: "Jan 2024 — Jul 2025",
    place: "Dubai, UAE · Hybrid (company HQ: Estonia)",
    role: "Product Manager (Contract)",
    company: "Inkrypt Videos",
    kind: "Secure video hosting & DRM",
    what: "Secure video-hosting and DRM platform.",
    built: [
      "Owned product strategy and roadmap; ran sprints across Engineering, Design and Customer Support and reported product and delivery metrics to the founders.",
      "Ran root-cause analysis on recurring video-processing failures and re-architected the pipeline with DevOps into parallel microservices: job failures brought under 9%.",
      "Shipped client-facing analytics (views, watch time, engagement) and an n8n-automated customer-support workflow.",
    ],
    impact: ["Job failures under 9%", "Client analytics", "n8n support automation"],
    tags: ["Product Strategy", "DRM", "Microservices", "DevOps", "n8n"],
    images: ["assets/uw-inkrypt-1.jpg", "assets/uw-inkrypt-2.jpg", "assets/uw-inkrypt-3.jpg"],
    caps: ["Result: job failures cut to under 9%", "How I thought: root cause first, then parallel microservices", "Shipped: client analytics + automated support"],
    pts: {
      problem: "Video-processing jobs kept failing, which hurt customers and flooded support.",
      think: "Find the root cause before patching. Split the pipeline so one failure cannot stop the rest.",
      solution: "Pipeline rebuilt with DevOps as parallel microservices: failures under 9%. Plus client analytics and n8n support automation.",
    },
    links: [{ url: "https://inkryptvideos.com", label: "Visit Inkrypt Videos" }],
  },
  {
    date: "Jul 2021 — Dec 2023",
    place: "Saudi Arabia · Remote",
    role: "Product Manager & Product Owner (Full-time)",
    company: "Fira AI",
    kind: "GovTech · Saudi government programme (NDA) · Matterport 3D & VR",
    what: "A Saudi government national digitization programme, built from scratch: Matterport scanning, converted into 3D, then shipped as VR, a native mobile app and a 3D web archive of sensitive national records. Two and a half years, multi-phase, under NDA.",
    built: [
      "Led a team of 11 engineers and designers; acted as Product Owner with the government stakeholder: owned scope, backlog, prioritisation and the release roadmap; managed timeline, NDA compliance and reporting.",
      "Matterport scans converted into full 3D models, then delivered as a VR experience, a native mobile app and a 3D web archive people can walk through.",
      "Introduced Jira-based sprint planning across teams: 18% less delivery slippage.",
      "Ran discovery with archive staff and translated their workflows into product requirements for a two-and-a-half-year, multi-phase delivery.",
    ],
    impact: ["Team of 11", "2.5-year multi-phase delivery", "18% less delivery slippage", "Matterport → 3D → VR + native app"],
    tags: ["GovTech", "Matterport", "3D / VR", "Product Owner", "Jira", "Agile"],
    images: ["assets/govvr-1.jpg", "assets/govvr-2.jpg", "assets/govvr-3.jpg"],
    caps: ["The programme: 11 people, 2.5 years, 18% less slippage", "How I thought: capture once with Matterport, reuse everywhere", "Solution: VR, native mobile app and 3D web archive"],
    pts: {
      problem: "Sensitive national records needed to be preserved and opened up digitally, without ever leaving NDA control.",
      think: "Start from how archive staff really work. Capture once with Matterport, reuse it everywhere. Deliver in phases so the stakeholder sees value early.",
      solution: "Matterport → 3D models → VR, a native mobile app and a 3D web archive, over 2.5 years with Jira sprints: 18% less slippage.",
    },
    note: "Client and screens are under NDA; the images are designed illustrations.",
    featured: true,
    nda: true,
  },
  {
    date: "Aug 2021 — Jul 2024",
    place: "UAE · Remote",
    role: "Python Developer & Product Consultant",
    company: "Awasis.ai",
    notOnCv: true, // not on the CV: hidden on /product, kept on /full
    kind: "AI Education & Robotics",
    what: "A portfolio of B2B/B2C digital products — AI education platforms, e-commerce, mobile apps and VR — delivered for international clients at Top Rated Plus (Upwork top 3%).",
    built: [
      "Owned product roadmaps for AI-driven educational robotics products.",
      "Ran discovery & stakeholder management for clients across 6 countries.",
      "Established a product-first model with flexible pricing for 50+ enterprise clients.",
    ],
    impact: ["10,000+ users", "+40% YoY revenue", "95% satisfaction", "+60% retention"],
    tags: ["AI EdTech", "VR", "E-commerce", "Top Rated Plus"],
    video: { id: "TAHexuZxpxA", poster: "https://img.youtube.com/vi/TAHexuZxpxA/maxresdefault.jpg" },
  },
  {
    date: "Jul 2020 — Jun 2021",
    place: "Dubai, UAE · Remote",
    role: "Product Manager",
    company: "SakeenahTours",
    kind: "B2C booking platform",
    what: "B2C Islamic-tourism booking platform (flights, hotels, Hajj and Umrah packages).",
    built: [
      "Owned vision and roadmap for the platform.",
      "Delivered the integrated booking system and a real-time admin dashboard.",
    ],
    impact: ["36% faster booking operations"],
    tags: ["B2C", "Booking", "Product Management"],
    images: ["assets/sakina-1.jpg"],
    caps: ["The booking platform: flights, hotels, Hajj and Umrah"],
    pts: {
      problem: "Flights, hotels, Hajj and Umrah packages were booked and managed by hand.",
      think: "Put every booking in one system, and give the team a live view of operations.",
      solution: "Integrated booking system and real-time admin dashboard: 36% faster booking operations.",
    },
    links: [{ url: "https://sakeenahtours.com/", label: "Visit Sakeenah Tours" }],
  },
  {
    date: "Jan 2019 — Jun 2020",
    place: "Cairo, Egypt · Hybrid",
    role: "Associate Product Manager",
    company: "AlaFein (Gazebo Productions)",
    kind: "Bilingual arts & culture app",
    what: "Bilingual arts-and-culture discovery app. First PM role.",
    built: [
      "Led a team of 8 (web, iOS/Android, DevOps, UI/UX) through an 18-month cycle from discovery to launch.",
      "Shipped event filtering, favourites, calendar integration and venue creation for cultural organisers.",
    ],
    impact: ["Team of 8", "18-month cycle"],
    tags: ["Mobile", "Product Management", "Agile"],
    images: ["assets/alafein-1.jpg", "assets/alafein-2.jpg", "assets/alafein-3.jpg"],
    caps: ["The app: discover events in Arabic and English", "Feature: filters and favourites", "Feature: venues and calendar"],
    pts: {
      problem: "Arts and culture events were hard to find, for audiences in two languages and for the organisers publishing them.",
      think: "Discovery first: what audiences search for, and what organisers need to publish in minutes.",
      solution: "A bilingual app with filters, favourites, calendar sync and venue creation, taken from discovery to launch with a team of 8.",
    },
    links: [
      { url: "https://apps.apple.com/eg/app/alafein/id1611144819", label: "App Store" },
      { url: "https://www.linkedin.com/showcase/alafein/posts/?feedView=all", label: "LinkedIn" },
    ],
  },
];

/* ---- CHAPTER ONE — The Educator (STEAM / robotics / CS teaching) ---- */
const EDUCATOR = [
  {
    date: "Jul — Aug 2017",
    place: "Nagoya, Japan",
    role: "Contestant — 1st Place, RoboCup Junior Egypt",
    company: "RoboCup Federation",
    kind: "Robotics competition",
    what: "Won 1st place at RoboCup Junior Egypt 2017 in the line-follower robotics category and advanced to the international competition in Nagoya, Japan.",
    built: [
      "Line-follower and object-detection robot.",
    ],
    impact: ["1st place, RoboCup Junior Egypt 2017"],
    tags: ["Robotics"],
    images: [
      "assets/robocup-japan.jpg",
      "assets/robocup-1.jpg",
      "assets/robocup-2.jpg",
      "assets/robocup-3.jpg",
      "assets/robocup-4.jpg",
      "assets/robocup-5.jpg",
      "assets/robocup-6.jpg",
    ],
    video: { id: "QEfibag-4l4", poster: "assets/robocup-2.jpg" },
    links: [],
    featured: true,
  },
  {
    date: "Aug 2022 — Jan 2026",
    place: "Remote · Part-time",
    role: "STEAM Session Lead; Data & AI Session Lead (Oct 2025 – Jan 2026)",
    company: "Udacity / DECI (Digital Egypt Cubs Initiative)",
    kind: "Blended-learning programme with the Egyptian government",
    what: "Delivered 100+ virtual lessons in computer fundamentals, AI and Python to 3,000+ students in Udacity's blended-learning programme with the Egyptian government (DECI).",
    built: [
      "Designed hands-on coding projects and weekly assessments that lifted student performance by 20%.",
      "Led blended-learning sessions on data analysis and AI fundamentals in the Udacity–Egyptian Government Nanodegree programme.",
    ],
    impact: ["3,000+ students", "100+ virtual lessons"],
    tags: ["Education", "Python", "AI"],
    images: ["assets/udacity-1.jpg", "assets/udacity-2.jpg"],
    links: [],
  },
  {
    date: "Jul 2024 — Sep 2024",
    place: "Dubai, UAE",
    role: "STEAM & Robotics Instructor",
    company: "Alpha M Educational and Sporting Services",
    kind: "Robotics · Top Schools",
    what: "Taught robotics and programming to teenagers in Dubai's top-tier schools — American School of Dubai (ASD), JESS and Kings' Schools.",
    built: [
      "Built interactive, project-based robotics modules — +40% engagement.",
      "Introduced students to real robotics-engineering concepts.",
    ],
    impact: ["ASD · JESS · Kings'", "+40% engagement"],
    tags: ["Robotics", "Project-based", "STEM"],
    note: "In line with child-safeguarding policy, student & classroom photos are not shown.",
    links: [],
  },
  {
    date: "Jul 2016 — Jul 2018",
    place: "Alexandria, Egypt · On-site",
    role: "ICT & STEAM Instructor",
    company: "AWASIS Science",
    kind: "Education",
    what: "Developed and taught the computer science, robotics and electronics curriculum (Python, Scratch, Arduino) with project-based learning.",
    built: [
      "Student assessment and progress tracking; LMS platforms (Google Classroom, Moodle).",
      "Coached the robotics team to 1st place at RoboCup Junior Egypt 2017 and the international finals in Nagoya, Japan.",
    ],
    impact: ["RoboCup Junior Egypt 2017 champions"],
    tags: ["Education", "Python", "Robotics"],
    localVideo: { src: "assets/awasis.mp4", poster: "assets/awasis-1.jpg" },
    images: ["assets/awasis-1.jpg", "assets/awasis-2.jpg", "assets/awasis-3.jpg"],
    links: [],
  },
  {
    date: "Feb 2020 — Jul 2022",
    place: "Online · Part-time",
    role: "Super Tutor & Python Instructor",
    company: "Preply · almentor · Robokids",
    kind: "Tutoring at Scale",
    what: "Independent teaching across leading platforms — 1,000+ tutoring hours on Preply, 650+ students on almentor, and LEGO robotics coaching for WRO competitions.",
    built: [
      "Delivered 1,000+ hours of Python, AI & robotics tutoring (95% satisfaction).",
      "Taught 650+ students on almentor — +25% retention & completion.",
      "Coached LEGO Mindstorms teams for World Robot Olympiad (WRO).",
    ],
    impact: ["1,000+ hours", "650+ students", "95% satisfaction"],
    tags: ["Python", "Scratch", "LEGO Robotics"],
    localVideo: { src: "assets/almentor.mp4", poster: "assets/almentor-poster.jpg" },
    links: [{ url: "https://www.almentor.net/courses/Python-Warm-Up-for-Machine-Learning", label: "View course" }],
  },
];

/* ---- CHAPTER TWO — The Builder (engineering / automation / EdTech dev) ---- */
const BUILDER = [
  {
    date: "2020 — 2024",
    place: "Worldwide · Remote",
    role: "Senior Software Engineer → Product Manager",
    company: "Upwork",
    notOnCv: true, // not on the CV: hidden on /product, kept on /full
    kind: "Top 3% Worldwide",
    what: "Started as a senior software engineer building AI-integrated EdTech products for global clients, then grew into a product manager role — owning roadmaps and leading development teams to ship scalable, custom learning solutions and automation tools.",
    built: [
      "Joined as a senior software engineer; progressed into product management.",
      "Managed AI-integrated EdTech projects, leading dev teams to delivery.",
      "Delivered custom e-learning platforms and automation tools.",
      "Earned $80K+ in freelance revenue at Top 3% worldwide standing.",
    ],
    impact: ["$80K+ delivered", "Top 3% globally", "Led dev teams"],
    tags: ["AI EdTech", "Django", "Automation"],
    images: ["assets/upwork.jpg", "assets/upwork-2.jpg"],
    links: [],
    featured: true,
  },
  {
    date: "2023",
    place: "Saudi Arabia · Remote",
    role: "Senior Python Developer",
    company: "Modernint (Linker)",
    notOnCv: true, // not on the CV: hidden on /product, kept on /full
    kind: "Automation Product",
    what: "Built 'Linker' — a Python SaaS tool that automatically applies to LinkedIn job postings, streamlining the job-search workflow end to end.",
    built: [
      "Developed the Linker automation product in Python.",
      "Drove a 40% increase in job-application efficiency.",
    ],
    impact: ["+40% efficiency", "Python SaaS"],
    tags: ["Python", "Selenium", "Automation"],
    links: [],
  },
  {
    date: "2022 — 2023",
    place: "USA · Remote",
    role: "Senior Python Developer",
    company: "Peakregroup",
    notOnCv: true, // not on the CV: hidden on /product, kept on /full
    kind: "Data Engineering",
    what: "Built a real-estate data product scraping U.S. state listings, then cleaning and structuring the data into usable, accurate datasets.",
    built: [
      "Designed a scraping pipeline for U.S. real-estate data.",
      "Cleaned and formatted data into Google Sheets for reliable analysis.",
    ],
    impact: ["Data pipelines", "Web scraping"],
    tags: ["Python", "Pandas", "Data"],
    links: [],
  },
];

const SKILLS = [
  {
    title: "Product Management",
    chips: ["Product Owner", "0 → 1 Products", "PRDs & User Stories", "Backlog & Sprint Planning", "End-to-End Lifecycle", "Product Strategy & Vision", "Discovery & Experimentation", "Roadmap Planning", "Backlog Prioritization", "Stakeholder Management", "User Research", "A/B Testing", "B2B & B2C", "KPI & Growth"],
  },
  {
    title: "AI & Emerging Tech",
    chips: ["Claude", "Large Language Models", "AI Prototyping", "AI Pipeline Optimization", "Prompt Engineering", "Computer Vision / OpenCV", "Machine Learning", "VR Experiences", "Matterport"],
  },
  {
    title: "STEAM Education & Pedagogy",
    chips: ["Project-Based Learning", "Inquiry-Based Learning", "STEM/STEAM Curriculum", "Makerspace Facilitation", "Differentiated Instruction", "Student Assessment", "EdTech Integration", "Workshop & Camp Delivery"],
  },
  {
    title: "Programming & Physical Computing",
    chips: ["Python", "C++ / C", "JavaScript", "Arduino", "Raspberry Pi", "ESP32 / micro:bit", "Sensors & Circuits", "Robotics (LEGO, VEX)", "ROS", "IoT"],
  },
  {
    title: "Engineering & Data",
    chips: ["Django", "Flask", "REST APIs", "NumPy / Pandas", "SQL / MySQL", "Selenium", "Web Scraping", "Power BI", "PCB Design (Eagle)", "SOLIDWORKS / CAD"],
  },
  {
    title: "Methodologies & Tools",
    chips: ["Agile & Scrum", "Jira", "Confluence", "Slack", "Google Classroom", "Moodle / Blackboard", "Data-Driven Decisions", "Cross-Functional Leadership", "Risk Management"],
  },
];

/* =========================================================
   INJECT CONTENT
   ========================================================= */
function linkBtn(j) {
  if (j.nda) {
    return `<span class="prod__cta prod__cta--nda"><span class="prod__lock">🔒</span> ${t("Under NDA")}</span>`;
  }
  const links = j.links || [];
  if (!links.length) return "";
  return `<div class="prod__ctas">` + links
    .map((l, k) =>
      `<a class="prod__cta${k > 0 ? " prod__cta--ghost" : ""}" href="${l.url}" target="_blank" rel="noopener">
        ${t(l.label)} <span class="prod__cta-arrow">↗</span></a>`
    )
    .join("") + `</div>`;
}
// Show a clean "Since {start-year}" label instead of a full date range.
const _MO = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function rangeLabel(date) {
  const parts = String(date).split(/—|–|-/).map((x) => x.trim());
  const m = (x) => { const mm = x.toLowerCase().match(/jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/); const y = x.match(/\d{4}/); return mm && y ? +y[0] * 12 + _MO[mm[0]] : null; };
  const a = m(parts[0] || ""), b = m(parts[1] || "");
  if (a == null || b == null) return date;
  const n = b - a + 1, y = Math.floor(n / 12), mo = n % 12;
  const dur = [y ? y + (y > 1 ? " yrs" : " yr") : "", mo ? mo + " mos" : ""].filter(Boolean).join(" ");
  return parts[0] + " – " + parts[1] + " · " + dur;
}
function sinceLabel(date) {
  if (VIEW === "product") return rangeLabel(date);
  const m = String(date).match(/\d{4}/); // first year in the range = when it started
  if (!m) return date;
  return (LANG === "ar" ? "منذ " : "Since ") + m[0];
}
// Shots shown inline per project; the remainder open in the lightbox.
const GALLERY_CAP = 4;
function cardHTML(j, i) {
  return `
  <article class="prod glass reveal${j.featured ? " prod--featured" : ""}${j.bg ? " prod--bg" : ""}" style="--d:${Math.min(i * 0.05, 0.3)}s${j.bg ? `; --card-bg:url('${j.bg}')` : ""}">
    ${j.featured && VIEW === "product" ? `<span class="prod__pin"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 3l5 5-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z"/></svg>Pinned · flagship project</span>` : ""}
    <div class="prod__top">
      <span class="prod__kind">${t(j.kind)}</span>
      <span class="prod__date">${sinceLabel(j.date)}</span>
    </div>
    <h3 class="prod__name">${j.company}</h3>
    <p class="prod__role">${t(j.role)} · ${t(j.place)}</p>
    <p class="prod__what">${t(j.what)}</p>
    ${j.video
      ? `<div class="prod__video" data-yt="${j.video.id}">
          <img class="prod__video-poster" src="${j.video.poster}" alt="${j.company}" loading="lazy" />
          <button class="prod__video-play" aria-label="Play video"><span>▶</span></button>
        </div>`
      : ""}
    ${j.localVideo
      ? `<div class="prod__video${j.localVideo.poster ? "" : " prod__video--dark"}" data-mp4="${j.localVideo.src}">
          ${j.localVideo.poster ? `<img class="prod__video-poster" src="${j.localVideo.poster}" alt="${j.company}" loading="lazy" />` : ""}
          <button class="prod__video-play" aria-label="Play video"><span>▶</span></button>
        </div>`
      : ""}
    ${(j.images && j.images.length)
      ? `<div class="prod__gallery${j.images.length === 1 ? " prod__gallery--single" : ""}">${j.images
          .map((src, i) => {
            // Only GALLERY_CAP shots stay on the page; the rest ride along hidden
            // so the lightbox can still page through the whole set.
            const over = j.images.length - GALLERY_CAP;
            const badge = (i === GALLERY_CAP - 1 && over > 0) ? ` data-more="+${over}"` : "";
            const cap = j.caps && j.caps[i];
            return `<a class="prod__shot${i >= GALLERY_CAP ? " is-extra" : ""}${cap ? " has-cap" : ""}"${badge} href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${cap || j.company}" loading="lazy" onerror="this.closest('.prod__shot').remove()" />${cap ? `<span class="prod__cap">${cap}</span>` : ""}</a>`;
          })
          .join("")}</div>`
      : ""}
    ${j.pts ? `<ol class="pts">
      <li class="pts__step"><span class="pts__k">Problem</span><p>${j.pts.problem}</p></li>
      <li class="pts__step"><span class="pts__k">How I thought</span><p>${j.pts.think}</p></li>
      <li class="pts__step pts__step--sol"><span class="pts__k">Solution</span><p>${j.pts.solution}</p></li>
    </ol>` : ""}
    <div class="prod__section">
      <span class="prod__label">${t("What I did")}</span>
      <ul class="prod__built">${j.built.map((b) => `<li>${t(b)}</li>`).join("")}</ul>
    </div>
    <div class="prod__impact">${j.impact.map((m) => `<span class="prod__metric">${t(m)}</span>`).join("")}</div>
    ${j.note ? `<p class="prod__note"><span class="prod__note-icon">🛡️</span> ${t(j.note)}</p>` : ""}
    <div class="prod__foot">
      <div class="prod__tags">${j.tags.map((tag) => `<span class="job__tag">${tag}</span>`).join("")}</div>
      ${linkBtn(j)}
    </div>
  </article>`;
}
// Sort key = start (month + year) of each entry, for newest-first ordering.
const _MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function startRank(date) {
  const s = String(date).toLowerCase();
  const y = (s.match(/\d{4}/) || ["0"])[0];
  const mm = s.match(/jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/);
  return (+y) * 100 + (mm ? _MONTHS[mm[0]] : 1);
}
function renderInto(id, list) {
  const el = document.getElementById(id);
  if (!el) return;
  // featured flagship pinned first, then newest-first by start date
  const sorted = [...list].sort((a, b) => {
    if (!!b.featured !== !!a.featured) return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
    return startRank(b.date) - startRank(a.date);
  });
  if (VIEW === "product" && id === "timeline") {
    el.classList.add("trk");
    el.innerHTML = `<div class="trk__line" aria-hidden="true"><div class="trk__fill"></div></div>` +
      sorted.map((j, i) => `<div class="trk__stop"><span class="trk__node" aria-hidden="true">${(String(j.date).match(/\d{4}/) || [""])[0]}</span>${cardHTML(j, i)}</div>`).join("");
    return;
  }
  el.innerHTML = sorted.map(cardHTML).join("");
}
function renderCards() {
  // Only what the CVs carry is shown, on every view (owner, 2026-11-23). An entry
  // marked notOnCv stays in this file but is not drawn; a chapter left empty is hidden.
  const onCv = (list) => list.filter((j) => !j.notOnCv);
  // /product keeps only Udacity from the teaching years (owner, 2026-12-14)
  renderInto("eduTimeline", VIEW === "product" ? EDUCATOR.filter((j) => /Udacity/.test(j.company)) : onCv(EDUCATOR));
  renderInto("buildTimeline", onCv(BUILDER));
  const buildSec = document.getElementById("builder");
  if (buildSec && !onCv(BUILDER).length) {
    buildSec.style.display = "none";
    document.querySelectorAll('a[href="#builder"]').forEach((a) => { a.style.display = "none"; });
    // with the middle chapter gone, the product chapter is the second one
    const idx = VIEW === "full" && document.querySelector("#work .section__index");
    if (idx) { idx.removeAttribute("data-i18n"); idx.textContent = document.documentElement.lang === "ar" ? "الفصل الثاني" : "CHAPTER TWO"; }
  }
  // /product shows only what is on the CV; /full keeps the whole story
  renderInto("timeline", onCv(JOBS));
  const skillsGrid = document.getElementById("skillsGrid");
  if (skillsGrid) {
    // /product carries the CV's skill groups word for word, plus what the page proves.
    const SKILLS_PM = [
      { title: "Product", chips: ["Product management", "Product Owner", "Product strategy", "Product road mapping", "Product discovery", "User research", "User stories", "Backlog management", "Sprint planning", "Prioritisation", "PRDs", "Business cases", "Go-to-market strategy", "Pricing", "KPIs / OKRs", "Stakeholder management", "Cross-functional team leadership", "Agile", "Scrum", "Kanban"] },
      { title: "Growth & Data", chips: ["SEO", "GEO (AI-search optimisation)", "A/B testing & experimentation", "Product analytics", "Data analysis", "SQL", "Data-driven decision making", "Usability testing"] },
      { title: "Technical & AI", chips: ["Python", "REST APIs", "Microservices", "SDLC", "CI/CD & DevOps pipelines", "Generative AI", "Large language models (LLM)", "AI agents", "Prompt engineering", "Claude-assisted development"] },
      { title: "3D, VR & Native Mobile", chips: ["Matterport", "3D models", "VR experiences", "3D web", "Native mobile apps", "iOS", "Android", "Web platforms & dashboards"] },
      { title: "Tools", chips: ["Jira", "Confluence", "Figma", "Notion", "Amplitude", "Mixpanel", "Google Search Console", "Postman", "Power BI", "n8n", "Git"] },
      { title: "Domains", chips: ["Government (B2G) programmes", "B2C & B2B SaaS", "Marketplaces & booking platforms", "Payments", "AI products", "Video DRM", "EdTech"] },
    ];
    skillsGrid.innerHTML = (VIEW === "product" ? SKILLS_PM : SKILLS).map(
      (s, i) => `
      <div class="skillcat reveal" style="--d:${i * 0.08}s">
        <h3>${t(s.title)}</h3>
        <div class="skillcat__chips">${s.chips.map((c) => `<span class="chip">${c}</span>`).join("")}</div>
      </div>`
    ).join("");
  }
}

/* =========================================================
   APPLY LANGUAGE (static text + direction) & TOGGLE
   ========================================================= */
function applyStatic() {
  const dict = STATIC[LANG] || STATIC.en;
  document.documentElement.lang = LANG;
  document.documentElement.dir = LANG === "ar" ? "rtl" : "ltr";
  document.body.classList.toggle("ar", LANG === "ar");
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const v = dict[el.getAttribute("data-i18n")];
    if (v != null) el.innerHTML = v;
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    const v = dict[el.getAttribute("data-i18n-ph")];
    if (v != null) el.setAttribute("placeholder", v);
  });
}

/* =========================================================
   MULTI-VIEW  —  /  (full story)  ·  /product  ·  /educator
   One codebase, three focused views over the same content.
   ========================================================= */
const VIEW = (() => {
  const p = location.pathname.replace(/\/+$/, "").toLowerCase();
  const q = new URLSearchParams(location.search).get("view");
  if (p.endsWith("/educator") || q === "educator") return "educator";
  if (p.endsWith("/full") || q === "full") return "full";
  if (p.endsWith("/product") || q === "product") return "product";
  return "product"; // default landing = product-only page
})();

// Per-view hero + section-label overrides (merged into STATIC before paint).
const VIEW_TEXT = {
  product: {
    en: {
      "hero.eyebrow": "PRODUCT MANAGER · PRODUCT OWNER · DUBAI",
      "hero.sub": "7+ years taking software <strong>from zero to launch</strong> as Product Manager and Product Owner. Led a team of 11 for 2.5 years on a <strong>Saudi government programme</strong>: Matterport scans turned into 3D, VR and a native mobile app. Grew <strong>GoBachaloria to 380 students, 10% paying, in 21 days with $0 ads</strong>.",
      "hero.btnPrimary": "See the products",
      "hero.stat1": "Years as PM / Product Owner", "hero.stat2": "Engineers &amp; designers led", "hero.stat3": "Students in 21 days, $0 ads", "hero.stat4": "Less delivery slippage",
      "work.index": "THE PRODUCTS", "work.title": "Software I've taken from zero to launch",
      "work.lead": "Each one built from scratch: the problem, what I owned as PM / Product Owner, and the result.",
      "nav.cta": "Download CV",
      "skills.index": "SKILLS", "contact.index": "CONTACT",
      "contact.title": "Let's talk<br /><span class=\"grad\">about the role.</span>",
      "contact.sub": "Open to <strong>Product Manager</strong> and <strong>Product Owner</strong> roles. Based in Dubai, available immediately, no notice period.",
      "how.index": "HOW I WORK", "how.title": "Four steps. Real examples.",
      "how.lead": "The same loop on every product I've led, from a government programme to a startup.",
      "how.s1h": "Discover", "how.s1p": "Talk to the people who use it. Weekly interviews with students and teachers at GoBachaloria; discovery with archive staff on the Saudi programme.",
      "how.s2h": "Decide", "how.s2p": "PRDs, user stories and one prioritised backlog. Scope and release roadmap agreed with the stakeholder before a sprint starts.",
      "how.s3h": "Deliver", "how.s3p": "Sprints with engineering and design, weekly demos, no surprises. Jira sprint planning cut delivery slippage by 18%.",
      "how.s4h": "Measure", "how.s4p": "Numbers decide what's next. Root-cause analysis took Inkrypt's video job failures under 9%; SEO and GEO brought GoBachaloria 380 students, 10% paying, in 21 days.",
      "reef.index": "PREPARED FOR MR. SAMER AMBAR · REEF LUXURY DEVELOPMENTS", "reef.title": "Innovation that pays back.",
      "reef.lead": "REEF put real money into R&D, patented a balcony nobody else has, and pushes for speed without compromising quality. I run software the same way: solve one real problem, prove the return, ship fast, and keep risk visible.",
      "reef.k1n": "380", "reef.k1": "students in 21 days, 10% paying, $0 ads",
      "reef.k2n": "18%", "reef.k2": "less delivery slippage after I changed sprint planning",
      "reef.k3n": "&lt;9%", "reef.k3": "video job failures after root-cause analysis",
      "reef.k4n": "36%", "reef.k4": "faster booking operations at SakeenahTours",
      "reef.w1h": "Days 1–30 · Listen and measure", "reef.w1p": "Meet sales, channel partners, finance and customer care. Map the buyer journey, from first enquiry to payment to handover, with the cost and delay at each step.",
      "reef.w2h": "Days 31–60 · Build the business case", "reef.w2p": "One backlog, ranked by return: each feature with its KPI, cost and risk. Agree the first release with leadership: leads to bookings, collections, partner deals.",
      "reef.w3h": "Days 61–90 · Ship, no compromise", "reef.w3p": "Sprints with weekly demos and a live risk log. First release out, measured, next one planned. Speed without cutting quality.",
      "reef.f1": "Matterport 3D and VR on the web: the same tech behind virtual property tours",
      "reef.f2": "Data before build, like REEF's wind and orientation study for every balcony",
      "reef.f3": "Product Owner for a team of 11 for 2.5 years, reporting to a government stakeholder",
      "edu.lead": "A computer science degree, PMP in progress, and years of teaching that taught me to explain technical work to anyone.",
      "build.index": "FOUNDATION · ENGINEERING", "build.title": "I build what I manage",
      "edu.index": "EDUCATION", "edu.title": "Education & certifications",
    },
    ar: {
      "hero.eyebrow": "مدير منتج · دبي · ذكاء اصطناعي · SaaS · تقنية حكومية",
      "hero.eyebrow": "مدير منتج · مالك منتج · دبي",
      "hero.sub": "أكثر من 7 سنوات أطلق برمجيات من الصفر كمدير منتج ومالك منتج. أهم أعمالي: برنامج حكومي سعودي قدت فيه فريقًا من 11 شخصًا لمدة سنتين ونصف لتسليم مسح ثلاثي الأبعاد بتقنية Matterport وأرشيف ويب VR/3D. ثم منصات حجز وفيديو وذكاء اصطناعي، منها GoBachaloria: 380 طالبًا و38 مشتركًا مدفوعًا (10%) في 21 يومًا بدون إعلانات. متاح فورًا في دبي.",
      "hero.stat1": "سنوات كمدير / مالك منتج", "hero.stat2": "مهندسين ومصممين قدتهم", "hero.stat3": "طالب في أول شهر بدون إعلانات", "hero.stat4": "تأخير تسليم أقل",
      "edu.lead": "بجانب عملي في المنتج، قدت جلسات Udacity مع الحكومة المصرية: أساسيات الحاسب والبيانات والذكاء الاصطناعي لأكثر من 3000 طالب.",
      "hero.btnPrimary": "شاهد المنتجات",
      "work.index": "المنتجات", "work.title": "برمجيات أطلقتها من الصفر",
      "work.lead": "كل منتج بُني من الصفر: المشكلة، وما كنت مسؤولًا عنه كمدير / مالك منتج، والنتيجة.",
      "build.index": "الأساس · الهندسة", "build.title": "أبني ما أديره",
      "edu.index": "التعليم", "edu.title": "Udacity",
    },
  },
  educator: {
    en: {
      "hero.eyebrow": "STEAM EDUCATOR · ROBOTICS · CS",
      "hero.sub": "A decade teaching <strong>STEAM, robotics and code</strong> to 3,000+ students across the UAE, USA, Saudi Arabia and Egypt — RoboCup champion, national-program session lead, and top-rated tutor. This is the teaching journey.",
      "hero.btnPrimary": "See the teaching",
      "edu.index": "THE TEACHING", "edu.title": "The Educator",
      "build.index": "ALSO · AS AN ENGINEER", "build.title": "I build the tech I teach",
      "work.index": "ALSO · AS A PRODUCT LEADER", "work.title": "And I lead EdTech products",
    },
    ar: {
      "hero.eyebrow": "مُعلّم STEAM · روبوتيات · علوم حاسب",
      "hero.sub": "عقد من تدريس <strong>STEAM والروبوتيات والبرمجة</strong> لأكثر من 3000 طالب عبر الإمارات وأمريكا والسعودية ومصر — بطل روبوكب، وقائد جلسات لبرنامج وطني، ومعلّم أعلى تقييمًا. هذه هي رحلة التدريس.",
      "hero.btnPrimary": "شاهد رحلة التدريس",
      "edu.index": "التدريس", "edu.title": "المُعلّم",
      "build.index": "أيضًا · كمهندس", "build.title": "أبني التقنية التي أدرّسها",
      "work.index": "أيضًا · كقائد منتج", "work.title": "وأقود منتجات تعليمية",
    },
  },
};

/* Three URLs, one file — so the three cannot each ship their own <head>.
   The markup carries the /product view, which is also the default, and the
   other two rewrite what a search engine and a link preview will read.

   Each is written for the person who would search for it: a company looking
   for a product manager, a school looking for someone to build or fix their
   learning programme, and someone deciding what to learn to get paid for it.

   Google renders JavaScript, so it sees these. Several AI crawlers do not,
   and read the markup as shipped — which is why the file's own <head> is a
   real page's description rather than a placeholder. */
const VIEW_META = {
  product: {
    path: "/product",
    title: "Ahmed Tarek — Product Manager & Product Owner, Dubai",
    description: "Product Manager and Product Owner in Dubai, 7+ years taking software from zero to launch: led a team of 11 on a Saudi government Matterport 3D and VR archive programme, and grew GoBachaloria to 380 students and 38 paying (10%) in 21 days, with zero ad spend. Available immediately.",
  },
  educator: {
    path: "/educator",
    title: "Ahmed Tarek — STEAM Educator & EdTech Consultant, Dubai",
    description: "A decade teaching STEAM, robotics and computer science to 3,000+ students across the UAE, USA, Saudi Arabia and Egypt — and building the learning programmes and platforms behind them, for schools, universities and ministries.",
  },
  full: {
    path: "/full",
    title: "Ahmed Tarek — Product Manager, Dubai",
    description: "Product Manager in Dubai with 7+ years in consumer, B2B and government products, plus a decade of teaching STEAM and computer science to 3,000+ students. Full story and CV.",
  },
};

if (VIEW !== "full") {
  Object.assign(STATIC.en, VIEW_TEXT[VIEW].en);
  Object.assign(STATIC.ar, VIEW_TEXT[VIEW].ar);
}

// Reorder / trim the page sections for the active view.
(function applyViewLayout() {
  const main = document.querySelector("main");
  if (!main) return;
  if (VIEW === "product") buildProductExtras(main);
  const FOR_REEF = /(^|[?&])for=reef\b/i.test(location.search);
  if (FOR_REEF) {
    // The REEF section already carries the numbers and the way of working,
    // so drop the repeats and the side doors to the teaching pages.
    document.body.classList.add("for-reef");
    // Hero buttons = the three things a CEO wants next.
    const acts = document.querySelector(".hero__actions");
    if (acts) acts.innerHTML =
      `<a href="#reef" class="btn btn--primary">How I can help REEF <span class="btn__arrow" aria-hidden="true">↓</span></a>` +
      `<a href="#work" class="btn btn--cv">My work experience <span class="btn__arrow" aria-hidden="true">↓</span></a>`;
    const st = document.querySelector(".hero__stats"); if (st) st.remove();
    document.querySelectorAll('.footer__views, .nav__menu, .nav__burger-sheet [data-view-link="full"], .nav__burger-sheet [data-view-link="educator"], .tabbar [data-view-tab="educator"], .tabbar [data-view-tab="full"]').forEach((el) => el.remove());
  }
  if (VIEW === "product") {
    const acts = document.querySelector(".hero__actions");
    if (acts) acts.insertAdjacentHTML("beforeend",
      `<a href="https://www.linkedin.com/in/ahmedtarekai" target="_blank" rel="noopener" class="btn btn--li" aria-label="LinkedIn profile (opens in a new tab)"><svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg></a>`);
  }
  if (VIEW === "product") visitLog();
  const ORDER = {
    full: ["about", "educator", "builder", "work", "skills", "contact"],
    product: FOR_REEF ? ["reef", "work", "educator", "skills", "contact"] : ["how", "work", "educator", "skills", "contact"],
    educator: ["educator", "skills", "contact"],
  }[VIEW];
  // remove sections not used by this view (e.g. the generic 3-chapter #about)
  ["about", "educator", "builder", "work", "skills", "contact", "how", "reef"].forEach((id) => {
    if (!ORDER.includes(id)) { const el = document.getElementById(id); if (el) el.remove(); }
  });
  // re-append in the desired order (hero stays first, untouched)
  ORDER.forEach((id) => { const el = document.getElementById(id); if (el) main.appendChild(el); });
  // hide nav links whose target section no longer exists
  document.querySelectorAll('.nav__links a[href^="#"]').forEach((a) => {
    const sel = a.getAttribute("href");
    if (sel.length > 1 && !document.querySelector(sel)) a.style.display = "none";
  });
  // point the hero primary button at the first content section of this view
  const primary = document.querySelector(".hero__actions .btn--primary");
  if (primary) primary.setAttribute("href", VIEW === "product" ? (FOR_REEF ? "#reef" : "#work") : "#educator");
  // the persona switcher is redundant on a single-identity page (and links to removed sections)
  if (VIEW !== "full") { const persona = document.querySelector(".persona"); if (persona) persona.remove(); }
  // the portrait belongs to /product only; there the stats speak to a hiring manager
  if (VIEW !== "product") { const ph = document.querySelector(".hero__photo"); if (ph) ph.remove(); }
  else {
    const PM_STATS = [[7, "+"], [11, ""], [380, ""], [18, "%"]];
    document.querySelectorAll(".hero__stats .stat__num").forEach((el, i) => {
      if (PM_STATS[i]) { el.dataset.count = PM_STATS[i][0]; el.dataset.suffix = PM_STATS[i][1]; }
    });
  }
  // mark active view in the footer switcher
  document.querySelectorAll("[data-view-link]").forEach((a) => {
    if (a.getAttribute("data-view-link") === VIEW) a.classList.add("is-current");
  });
  // The phone tab bar shows which of the three views you are on, the way an
  // app's tab bar does.
  document.querySelectorAll("[data-view-tab]").forEach((a) => {
    a.classList.toggle("is-on", a.getAttribute("data-view-tab") === VIEW);
    if (a.getAttribute("data-view-tab") === VIEW) a.setAttribute("aria-current", "page");
  });
  document.body.dataset.view = VIEW;
  applyViewMeta();
})();

/** /product extras: the "How I work" track, the private ?for=reef plan, recruiter nav. */
function buildProductExtras(main) {
  const mk = (html) => { const d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstChild; };
  main.appendChild(mk(`
    <section class="section how" id="how">
      <div class="section__head">
        <span class="section__index" data-i18n="how.index"></span>
        <h2 class="section__title reveal" data-i18n="how.title"></h2>
        <p class="section__lead reveal" style="--d:.1s" data-i18n="how.lead"></p>
      </div>
      <ol class="how__steps">
        ${[1, 2, 3, 4].map((n) => `<li class="how__step glass reveal" style="--d:${n * 0.09}s"><span class="how__num">0${n}</span><h3 data-i18n="how.s${n}h"></h3><p data-i18n="how.s${n}p"></p></li>`).join("")}
      </ol>
    </section>`));
  main.appendChild(mk(`
    <section class="section reef" id="reef">
      <div class="reef__card">
        <div class="section__head">
          <span class="section__index" data-i18n="reef.index"></span>
          <h2 class="section__title reveal" data-i18n="reef.title"></h2>
          <p class="section__lead reveal" style="--d:.1s" data-i18n="reef.lead"></p>
        </div>
        <div class="reef__kpis">
          ${[1, 2, 3, 4].map((n) => `<div class="reef__kpi reveal" style="--d:${n * 0.08}s"><b data-i18n="reef.k${n}n"></b><span data-i18n="reef.k${n}"></span></div>`).join("")}
        </div>
        <a class="reef__jump" href="#work">See the projects behind these numbers <span aria-hidden="true">↓</span></a>
        <ul class="reef__fit">
          ${[1, 2, 3].map((n) => `<li class="reveal" style="--d:${0.3 + n * 0.08}s"><span class="reef__tick">✓</span><span data-i18n="reef.f${n}"></span></li>`).join("")}
        </ul>
        <ol class="reef__weeks">
          ${[1, 2, 3].map((n) => `<li class="reef__week reveal" style="--d:${n * 0.1}s"><span class="reef__bar"><i></i></span><h3 data-i18n="reef.w${n}h"></h3><p data-i18n="reef.w${n}p"></p></li>`).join("")}
        </ol>
        <div class="case reveal">
          <div class="case__head">
            <span class="case__tag">Business case · sample</span>
            <h3>Buyer portal: installments, receipts and build progress in one place</h3>
            <p class="case__note">Illustrative: the assumptions get replaced with REEF's real numbers in the first 30 days.</p>
          </div>
          <dl class="case__rows">
            <div class="case__row" style="--r:0"><dt>Problem</dt><dd>Off-plan buyers pay over years. Late installments and “where is my unit?” calls cost cash flow and team time.</dd></div>
            <div class="case__row" style="--r:1"><dt>MVP · 10 weeks</dt><dd>Installment reminders with online pay, instant receipts, and build progress with photos and 3D, in one buyer portal.</dd></div>
            <div class="case__row" style="--r:2"><dt>Cost</dt><dd>One squad (PM, 2 engineers, designer, QA) for about 10 weeks, on the payment gateway REEF already uses.</dd></div>
            <div class="case__row" style="--r:3"><dt>Return</dt><dd>Installments arrive on time to fund construction, fewer support calls per buyer, and happier buyers who refer the next one.</dd></div>
            <div class="case__row" style="--r:4"><dt>Risk → control</dt><dd>Low adoption → pilot on one project first (REEF 999, handover Q2 2027). Payment security → existing gateway, no card data stored.</dd></div>
            <div class="case__row" style="--r:5"><dt>KPIs</dt><dd>% of installments paid on time · days to collect · support tickets per buyer · monthly active buyers.</dd></div>
          </dl>
          <div class="case__gate"><span>Decision gate</span>Roll out to every project only if on-time installments improve by 10% or more in the pilot.</div>
          <a class="case__link" href="#work">This is how I worked on every project below <span aria-hidden="true">↓</span></a>
        </div>
      </div>
    </section>`));
  // A recruiter needs the CV, not the consulting funnel: drop the home-page links
  // and turn the top button into the CV download.
  document.querySelectorAll('.nav__links a[href="/#platform"], .nav__links a[href="/#help"], .nav__links a[href="/#about"], .nav__burger-sheet a[href="/#platform"], .nav__burger-sheet a[href="/#help"], .nav__burger-sheet a[href="/#about"]').forEach((a) => a.remove());
  document.querySelectorAll(".nav__cta, .nav__burger-cta").forEach((a) => {
    a.removeAttribute("data-book"); a.setAttribute("data-cta", "resume"); a.setAttribute("download", "");
  });
  const ghost = document.querySelector(".hero__actions .btn--ghost"); if (ghost) ghost.remove();
  // Practical facts a UAE employer checks first, next to "Open to work".
  const top = document.querySelector(".hero__topline");
  if (top) top.insertAdjacentHTML("beforeend",
    `<span class="hero__fact"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14M6 17l1.5-6h9L18 17M7 11l1.5-4h7L17 11"/><circle cx="8" cy="17" r="1.6"/><circle cx="16" cy="17" r="1.6"/></svg>UAE driving licence · 2.5 yrs</span>` +
    `<span class="hero__fact"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.4"/><path d="M14 10h4M14 14h4"/></svg>UAE resident · NOC 1 yr</span>`);
  // Education: credentials first, the Udacity teaching card after them.
  const edu = document.getElementById("eduTimeline");
  if (edu) edu.insertAdjacentHTML("beforebegin", `<div class="creds">${[
    ["🎓", "BSc Computer Science", "El Shorouk Academy · 2023 · completed alongside work"],
    ["📘", "PMP (PMI)", "Preparation in progress", true],
    ["🧠", "HarvardX CS50 AI", "Artificial intelligence with Python"],
    ["💻", "HarvardX CS50", "Introduction to Computer Science"],
    ["📊", "Udacity", "Intro to Machine Learning"],
    ["🌐", "Languages", "Arabic (native) · English (fluent)"],
  ].map(([ic, h, p, live], i) => `<div class="cred reveal${live ? " cred--live" : ""}" style="--d:${i * 0.07}s"><span class="cred__ic">${ic}</span><div><b>${h}</b><span>${p}</span>${live ? `<em class="cred__badge"><i></i>In progress</em>` : ""}</div></div>`).join("")}</div>
    <p class="creds__also">Also taught</p>`);
  // The CV stays one tap away: a floating button once the hero is out of view.
  const fab = document.createElement("a");
  fab.className = "cv-fab"; fab.setAttribute("data-cta", "resume"); fab.setAttribute("download", "");
  fab.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg><span>Download CV</span>`;
  document.body.appendChild(fab);
  const heroEl = document.getElementById("hero");
  if (heroEl) new IntersectionObserver(([e]) => fab.classList.toggle("on", !e.isIntersecting), { threshold: 0.15 }).observe(heroEl);
}

/* Private visitor log for /product (owner's dashboard → Visitors). One row per page open:
   time, city, device (filled in by the server), how far they scrolled, how long they read,
   which sections they reached, and whether they took the CV or opened LinkedIn.
   No cookie and nothing stored on the visitor's device. */
function visitLog() {
  if (!/^https?:$/.test(location.protocol) || /^(localhost|127\.)/.test(location.hostname)) return;
  const v = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, "");
  const path = location.pathname + location.search;
  const t0 = Date.now(); let shown = 0, shownAt = document.hidden ? 0 : t0, depth = 0, pings = 0;
  const seen = [];
  const secs = () => Math.round((shown + (shownAt ? Date.now() - shownAt : 0)) / 1000);
  const send = (e) => {
    try {
      fetch("/api/cms?resource=visits", {
        method: "POST", keepalive: true, credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({ v, e, path, d: depth, s: secs(), sec: seen.join(",") }, e === "open" ? {
          ref: document.referrer ? new URL(document.referrer).hostname : "",
          scr: screen.width + "x" + screen.height, lang: navigator.language,
          me: (() => { try { return localStorage.getItem("at_owner") === "1" ? 1 : 0; } catch (_) { return 0; } })(),
        } : {})),
      }).catch(() => {});
    } catch (_) {}
  };
  send("open");
  addEventListener("scroll", () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    if (h > 0) depth = Math.max(depth, Math.round((scrollY / h) * 100));
  }, { passive: true });
  const io = new IntersectionObserver((es) => es.forEach((en) => {
    if (en.isIntersecting && !seen.includes(en.target.id)) { seen.push(en.target.id); }
  }), { threshold: 0.25 });
  document.querySelectorAll("main > section[id]").forEach((el) => io.observe(el));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { if (shownAt) shown += Date.now() - shownAt; shownAt = 0; send("ping"); }
    else shownAt = Date.now();
  });
  const iv = setInterval(() => { if (!document.hidden) send("ping"); if (++pings >= 40) clearInterval(iv); }, 30000);
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest && ev.target.closest("a");
    if (!a) return;
    if (a.matches('[data-cta="resume"], [href$=".pdf"]')) send("cv");
    else if (/linkedin\.com/.test(a.href)) send("linkedin");
  }, true);
}

/* The product track: the line fills as you scroll, each stop lights up as you reach it. */
function trackMotion() {
  const trk = document.querySelector(".trk");
  if (!trk) return;
  const stops = [...trk.querySelectorAll(".trk__stop")];
  const seen = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("seen"); seen.unobserve(e.target); }
  }), { threshold: 0.08 });
  stops.forEach((s) => seen.observe(s));
  let raf = 0;
  const tick = () => {
    raf = 0;
    const r = trk.getBoundingClientRect(), mark = innerHeight * 0.6;
    const p = Math.max(0, Math.min(1, (mark - r.top) / r.height));
    trk.style.setProperty("--p", p.toFixed(4));
    stops.forEach((s) => s.classList.toggle("on", s.getBoundingClientRect().top + 40 < mark));
  };
  addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(tick); }, { passive: true });
  addEventListener("resize", tick);
  tick();
}

/* Extra motion on /product: words rise, numbers count, photo tilts, buttons lean. */
function productMotion() {
  if (VIEW !== "product") return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // section titles rise word by word (only plain-text titles)
  document.querySelectorAll(".section__title").forEach((h) => {
    if (h.children.length) return;
    h.innerHTML = h.textContent.trim().split(/\s+/).map((w, i) => `<span class="w"><span style="--i:${i}">${w}</span></span>`).join(" ");
    h.classList.add("words");
  });
  if (calm) return;
  // REEF numbers count up once visible
  const kpiObs = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    kpiObs.unobserve(e.target);
    const b = e.target, raw = b.textContent, m = raw.match(/[\d.]+/);
    if (!m) return;
    const end = +m[0], pre = raw.slice(0, m.index), post = raw.slice(m.index + m[0].length), t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 1400), v = Math.round(end * (1 - Math.pow(1 - k, 3)));
      b.textContent = pre + v + post;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), { threshold: 0.6 });
  document.querySelectorAll(".reef__kpi b").forEach((b) => kpiObs.observe(b));
  // portrait tilts toward the pointer
  const ph = document.querySelector(".hero__photo");
  if (ph && matchMedia("(hover: hover)").matches) {
    ph.addEventListener("pointermove", (e) => {
      const r = ph.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      ph.style.transform = `perspective(900px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg)`;
    });
    ph.addEventListener("pointerleave", () => { ph.style.transform = ""; });
  }
  // hero buttons lean toward the pointer
  document.querySelectorAll(".hero__actions .btn, .nav__cta").forEach((btn) => {
    btn.addEventListener("pointermove", (e) => {
      const r = btn.getBoundingClientRect();
      btn.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.3}px)`;
    });
    btn.addEventListener("pointerleave", () => { btn.style.transform = ""; });
  });
}

/** Point the title, description, canonical and link preview at this view. */
function applyViewMeta() {
  const meta = VIEW_META[VIEW] || VIEW_META.product;
  const url = "https://ahmedtarek.tech" + meta.path;

  document.title = meta.title;
  set("meta[name='description']", "content", meta.description);
  set("link[rel='canonical']", "href", url);
  set("meta[property='og:url']", "content", url);
  set("meta[property='og:title']", "content", meta.title);
  set("meta[property='og:description']", "content", meta.description);
  set("meta[name='twitter:title']", "content", meta.title);
  set("meta[name='twitter:description']", "content", meta.description);

  // The structured data names this page too, so it moves with the rest.
  const ld = document.head.querySelector('script[type="application/ld+json"]');
  if (ld) {
    try {
      const data = JSON.parse(ld.textContent);
      const page = (data["@graph"] || []).find((n) => n["@type"] === "ProfilePage");
      if (page) {
        page["@id"] = url + "#page";
        page.url = url;
        page.name = meta.title;
        page.description = meta.description;
        ld.textContent = JSON.stringify(data, null, 2);
      }
    } catch (e) { /* leave the shipped copy alone rather than write nonsense */ }
  }

  function set(selector, attr, value) {
    const el = document.head.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  }
}

// Wire the Résumé download + Book-a-call buttons from SITE_CONFIG.
(function wireCTAs() {
  const cfg = window.SITE_CONFIG || {};
  // educator page hands out the CS-instructor CV; product/full use the PM CV
  const resumeUrl = (VIEW === "educator" && cfg.RESUME_URL_EDU) ? cfg.RESUME_URL_EDU : cfg.RESUME_URL;
  const urls = { resume: resumeUrl, book: cfg.BOOKING_URL };
  document.querySelectorAll("[data-cta]").forEach((el) => {
    const url = (urls[el.dataset.cta] || "").trim();
    if (url && url.indexOf("XXX") === -1) {
      el.setAttribute("href", url);
      el.classList.remove("btn--soon");
      el.removeAttribute("aria-disabled");
      if (el.dataset.cta === "book") { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener"); el.removeAttribute("download"); }
    } else {
      el.classList.add("btn--soon");
      el.setAttribute("aria-disabled", "true");
      el.removeAttribute("download");
      el.title = "Coming soon";
      el.addEventListener("click", (e) => e.preventDefault());
    }
  });
})();

// initial paint
// In-page links (#reef, #work, …) glide to their section under the fixed nav,
// the same on the live site and in a local preview with a <base> tag.
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  const id = a && a.getAttribute("href").slice(1);
  const el = id && document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
});
renderCards();
applyStatic();
trackMotion();
productMotion();


/* =========================================================
   REVEAL ON SCROLL
   ========================================================= */
const io = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    });
  },
  { threshold: 0.12 }
);
document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

/* =========================================================
   NAV + SCROLL PROGRESS
   ========================================================= */
const nav = document.getElementById("nav");
const progress = document.getElementById("scrollProgress");
function onScroll() {
  const y = window.scrollY;
  nav.classList.toggle("scrolled", y > 40);
  const h = document.documentElement.scrollHeight - window.innerHeight;
  progress.style.width = (h > 0 ? (y / h) * 100 : 0) + "%";
}
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

/* =========================================================
   COUNT-UP STATS
   ========================================================= */
function animateCount(el) {
  const target = +el.dataset.count;
  const suffix = el.dataset.suffix || "";
  const dur = 1600;
  let start = null;
  const fmt = (n) => (target >= 1000 ? Math.round(n).toLocaleString() : Math.round(n));
  function step(ts) {
    if (!start) start = ts;
    const p = Math.min((ts - start) / dur, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(target * eased) + suffix;
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}
const statObs = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        animateCount(e.target);
        statObs.unobserve(e.target);
      }
    });
  },
  { threshold: 0.6 }
);
document.querySelectorAll(".stat__num").forEach((el) => statObs.observe(el));

/* =========================================================
   COOKIE CONSENT
   ========================================================= */
(function () {
  const banner = document.getElementById("cookieBanner");
  if (!banner) return;
  let stored = null;
  try { stored = localStorage.getItem("cookie-consent"); } catch (e) {}

  function save(v) { try { localStorage.setItem("cookie-consent", v); } catch (e) {} }
  function hide() { banner.classList.remove("show"); setTimeout(() => (banner.hidden = true), 400); }

  if (!stored) {
    banner.hidden = false;
    requestAnimationFrame(() => setTimeout(() => banner.classList.add("show"), 400));
  }
  document.getElementById("cookieAccept").addEventListener("click", () => {
    save("granted");
    if (window.__initAnalytics) window.__initAnalytics();
    hide();
  });
  document.getElementById("cookieDecline").addEventListener("click", () => {
    save("denied");
    hide();
  });
})();

/* =========================================================
   CONTACT FORM (Formspree) + fallback to email
   ========================================================= */
const EMAIL = "se.ahmedtprofile@gmail.com";
const form = document.getElementById("contactForm");
if (form) {
  const status = document.getElementById("formStatus");
  const btn = form.querySelector(".form__submit");
  const cfg = window.SITE_CONFIG || {};
  const hasFormspree = cfg.FORMSPREE_ID && cfg.FORMSPREE_ID.indexOf("XXX") === -1;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);

    // No Formspree ID yet → open the visitor's email client pre-filled.
    if (!hasFormspree) {
      const body =
        `Name: ${data.get("name")}\nEmail: ${data.get("email")}\n` +
        `Company: ${data.get("company") || "-"}\n\n${data.get("message")}`;
      window.location.href =
        `mailto:${EMAIL}?subject=${encodeURIComponent("Portfolio enquiry")}` +
        `&body=${encodeURIComponent(body)}`;
      return;
    }

    btn.disabled = true;
    status.className = "form__status";
    status.textContent = "Sending…";
    try {
      const res = await fetch(`https://formspree.io/f/${cfg.FORMSPREE_ID}`, {
        method: "POST",
        body: data,
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        form.reset();
        status.textContent = "Thanks — your message is on its way. I'll be in touch soon.";
        status.className = "form__status is-ok";
        if (window.gtag) gtag("event", "generate_lead", { form: "contact" });
      } else {
        status.textContent = `Something went wrong. You can email me directly at ${EMAIL}.`;
        status.className = "form__status is-err";
      }
    } catch {
      status.textContent = `Network issue. You can email me directly at ${EMAIL}.`;
      status.className = "form__status is-err";
    } finally {
      btn.disabled = false;
    }
  });
}

/* Track outbound "Visit product" clicks (only if GA is active) */
document.addEventListener("click", (e) => {
  const link = e.target.closest(".prod__cta[href]");
  if (link && window.gtag) {
    gtag("event", "product_click", {
      product: link.closest(".prod")?.querySelector(".prod__name")?.textContent || "unknown",
      url: link.href,
    });
  }
});

/* =========================================================
   INLINE VIDEO — click poster to load & play the embed
   ========================================================= */
document.addEventListener("click", (e) => {
  const box = e.target.closest(".prod__video");
  if (!box || box.dataset.loaded) return;
  box.dataset.loaded = "1";
  if (box.dataset.mp4) {
    box.innerHTML =
      `<video src="${box.dataset.mp4}" controls autoplay playsinline preload="metadata"></video>`;
    if (window.gtag) gtag("event", "video_play", { src: box.dataset.mp4 });
    return;
  }
  const id = box.dataset.yt;
  box.innerHTML =
    `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1" ` +
    `title="RoboCup video" frameborder="0" ` +
    `allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  if (window.gtag) gtag("event", "video_play", { id });
});

/* =========================================================
   LIGHTBOX — click a gallery image to view full-screen
   ========================================================= */
const lb = document.getElementById("lightbox");
const lbImg = lb ? lb.querySelector(".lightbox__img") : null;
let lbGroup = [];
let lbIndex = 0;

function lbShow(i) {
  lbIndex = (i + lbGroup.length) % lbGroup.length;
  lbImg.src = lbGroup[lbIndex];
}
function lbOpen(group, i) {
  lbGroup = group;
  lb.classList.add("open");
  document.body.style.overflow = "hidden";
  lbShow(i);
}
function lbClose() {
  lb.classList.remove("open");
  document.body.style.overflow = "";
  lbImg.removeAttribute("src");
}

if (lb) {
  document.addEventListener("click", (e) => {
    const shot = e.target.closest(".prod__shot");
    if (!shot) return;
    e.preventDefault();
    const gallery = shot.closest(".prod__gallery");
    const shots = [...gallery.querySelectorAll(".prod__shot")];
    lbOpen(shots.map((s) => s.getAttribute("href")), shots.indexOf(shot));
  });
  lb.querySelector(".lightbox__close").addEventListener("click", lbClose);
  lb.querySelector(".lightbox__prev").addEventListener("click", () => lbShow(lbIndex - 1));
  lb.querySelector(".lightbox__next").addEventListener("click", () => lbShow(lbIndex + 1));
  lb.addEventListener("click", (e) => { if (e.target === lb) lbClose(); });
  document.addEventListener("keydown", (e) => {
    if (!lb.classList.contains("open")) return;
    if (e.key === "Escape") lbClose();
    else if (e.key === "ArrowLeft") lbShow(lbIndex - 1);
    else if (e.key === "ArrowRight") lbShow(lbIndex + 1);
  });
}

/* =========================================================
   CUSTOM CURSOR
   ========================================================= */
const cursor = document.getElementById("cursorGlow");
let cx = window.innerWidth / 2, cy = window.innerHeight / 2, tx = cx, ty = cy;
window.addEventListener("mousemove", (e) => { tx = e.clientX; ty = e.clientY; });
document.querySelectorAll("a, .btn, .glass, .prod, .prod__cta, .skillcat, .chip").forEach((el) => {
  el.addEventListener("mouseenter", () => cursor.classList.add("big"));
  el.addEventListener("mouseleave", () => cursor.classList.remove("big"));
});
function cursorLoop() {
  cx += (tx - cx) * 0.18;
  cy += (ty - cy) * 0.18;
  cursor.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
  requestAnimationFrame(cursorLoop);
}
cursorLoop();

/* =========================================================
   3D CARD TILT
   ========================================================= */
document.querySelectorAll(".tilt").forEach((card) => {
  card.addEventListener("mousemove", (e) => {
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    card.style.transform = `perspective(700px) rotateY(${px * 10}deg) rotateX(${-py * 10}deg) translateY(-4px)`;
  });
  card.addEventListener("mouseleave", () => { card.style.transform = ""; });
});

/* =========================================================
   BACKGROUND PARALLAX (scroll + pointer) — no WebGL
   ========================================================= */
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const aurora = document.querySelector(".aurora");
let auroraTX = 0, auroraTY = 0, auroraX = 0, auroraY = 0, lastScroll = window.scrollY || 0;

if (aurora && !reduceMotion) {
  window.addEventListener("mousemove", (e) => {
    auroraTX = (e.clientX / window.innerWidth - 0.5) * 34;
    auroraTY = (e.clientY / window.innerHeight - 0.5) * 34;
  });
  window.addEventListener("scroll", () => { lastScroll = window.scrollY; }, { passive: true });
  (function auroraLoop() {
    auroraX += (auroraTX - auroraX) * 0.06;
    auroraY += (auroraTY - auroraY) * 0.06;
    aurora.style.transform = `translate3d(${auroraX}px, ${auroraY + lastScroll * 0.08}px, 0)`;
    aurora.style.filter = `hue-rotate(${lastScroll * 0.04}deg)`;
    requestAnimationFrame(auroraLoop);
  })();
}

/* Scroll-driven hero fade + section-depth parallax intentionally removed —
   no fade/motion tied to scrolling. Content stays fully static as you scroll. */
