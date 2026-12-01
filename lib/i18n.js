'use strict';
const D = {
  home: ['الرئيسية', 'Home'], shop: ['المتجر', 'Shop'], login: ['تسجيل الدخول', 'Log in'], register: ['إنشاء حساب', 'Sign up'],
  logout: ['خروج', 'Log out'], account: ['حسابي', 'My account'], orders: ['طلباتي', 'My orders'], tickets: ['الدعم', 'Support'],
  admin: ['لوحة التحكم', 'Dashboard'], email: ['البريد الإلكتروني', 'Email'], password: ['كلمة المرور', 'Password'],
  name: ['الاسم', 'Name'], phone: ['رقم الموبايل', 'Phone'], confirm_password: ['تأكيد كلمة المرور', 'Confirm password'],
  hero_title: ['اشحن ألعابك فوراً', 'Top up your games instantly'], hero_sub: ['شدات ببجي، جواهر فري فاير وأكتر بأسعار مميزة ودفع سهل بفودافون كاش وإنستا باي', 'PUBG UC, Free Fire diamonds and more at great prices. Pay easily with Vodafone Cash & InstaPay'],
  browse: ['تصفح المنتجات', 'Browse products'], games: ['الألعاب', 'Games'], all: ['الكل', 'All'], buy: ['اشتري الآن', 'Buy now'],
  price: ['السعر', 'Price'], egp: ['ج.م', 'EGP'], out_of_stock: ['نفذت الكمية', 'Out of stock'], in_stock: ['متاح', 'In stock'],
  checkout: ['إتمام الطلب', 'Checkout'], qty: ['الكمية', 'Quantity'], coupon: ['كود الخصم', 'Coupon code'], apply: ['تطبيق', 'Apply'],
  use_points: ['استخدم نقاطك', 'Use points'], your_points: ['نقاطك', 'Your points'], subtotal: ['الإجمالي الفرعي', 'Subtotal'],
  discount: ['الخصم', 'Discount'], points_discount: ['خصم النقاط', 'Points discount'], total: ['الإجمالي', 'Total'],
  pay_method: ['طريقة الدفع', 'Payment method'], vodafone: ['فودافون كاش', 'Vodafone Cash'], instapay: ['إنستا باي', 'InstaPay'],
  pay_to: ['حوّل المبلغ إلى', 'Transfer the amount to'], sender_number: ['الرقم/الحساب اللي حوّلت منه', 'Number/account you sent from'],
  proof: ['سكرين شوت التحويل', 'Transfer screenshot'], proof_hint: ['صورة PNG أو JPG أو WEBP، حتى 3 ميجا', 'PNG, JPG or WEBP image, up to 3 MB'],
  place_order: ['تأكيد الطلب', 'Place order'], status: ['الحالة', 'Status'], date: ['التاريخ', 'Date'], order_code: ['كود الطلب', 'Order code'],
  pending: ['قيد المراجعة', 'Pending review'], processing: ['جاري التنفيذ', 'Processing'], completed: ['تم التنفيذ', 'Completed'],
  rejected: ['مرفوض', 'Rejected'], open: ['مفتوحة', 'Open'], closed: ['مغلقة', 'Closed'],
  new_ticket: ['تذكرة جديدة', 'New ticket'], subject: ['الموضوع', 'Subject'], message: ['الرسالة', 'Message'], send: ['إرسال', 'Send'],
  reply: ['رد', 'Reply'], close: ['إغلاق', 'Close'], save: ['حفظ', 'Save'], delete: ['حذف', 'Delete'], edit: ['تعديل', 'Edit'], add: ['إضافة', 'Add'],
  continue_whatsapp: ['كمّل على واتساب', 'Continue on WhatsApp'],
  whatsapp_note: ['المنتج ده محتاج تكمل مع الدعم على واتساب. ابعت كود الطلب فقط. ممنوع تبعت باسورد حسابك في أي مكان غير اللي الدعم يوضحه لك.', 'This product needs you to continue with support on WhatsApp. Send the order code only. Never post your account password anywhere in the site.'],
  no_password_note: ['لن نطلب منك كلمة سر حسابك في اللعبة في الموقع.', 'We never ask for your game password on this site.'],
  maintenance: ['صيانة', 'Maintenance'], footer_rights: ['جميع الحقوق محفوظة', 'All rights reserved'],
  not_found: ['الصفحة غير موجودة', 'Page not found'], error: ['حدث خطأ', 'Something went wrong'],
  my_points: ['نقاط الولاء', 'Loyalty points'], points_info: ['اكسب نقاط مع كل عملية شراء واستبدلها بخصم', 'Earn points on every purchase and redeem them for discounts'],
  secure: ['دفع آمن', 'Secure payment'], fast: ['تنفيذ سريع', 'Fast delivery'], support247: ['دعم متواصل', 'Always-on support'],
  language: ['English', 'العربية'], search: ['ابحث عن منتج', 'Search products'], view: ['عرض', 'View'], details: ['التفاصيل', 'Details'],
  no_results: ['لا توجد نتائج', 'No results'], welcome: ['أهلاً', 'Welcome'], order_placed: ['تم استلام طلبك وهيتراجع قريباً', 'Your order was received and will be reviewed shortly'],
  admin_note: ['ملاحظة الإدارة', 'Admin note'], sold_with_points: ['نقاط مكتسبة', 'Points earned'],
};
function make(lang) {
  const i = lang === 'en' ? 1 : 0;
  return (k) => (D[k] ? D[k][i] : k);
}
module.exports = { make };
