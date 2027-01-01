import type { Bed, DemoRole, DemoState, LocalRecord } from '../demoTypes';
export const dateAt = (days = 0, base = new Date()) => new Date(base.getTime() + days * 86400000).toISOString().slice(0, 10);
export const propertyNames = ['GreenNest Premium PG', 'UrbanStay Co-Living', "Sri Lakshmi Women's PG", "Elite Men's Residency", 'Comfort Hub PG', 'Sunrise Executive Stay', 'Maple Living Spaces', 'Royal Comfort PG', "Harmony Women's Residency", 'CityNest Budget PG'];
export const expenseCategories = ['Food', 'Travel', 'Shopping', 'Rent', 'Groceries', 'Entertainment', 'Health', 'Other'];
export const businessCategories = ['Electricity', 'Water', 'Building rent', 'Staff salaries', 'Groceries', 'Food supplies', 'Maintenance', 'Internet', 'Cleaning', 'Gas', 'Repairs', 'Miscellaneous'];
export function seedDemo(role: DemoRole, now = new Date()): DemoState {
  const day = (offset = 0) => dateAt(offset, now);
  const properties = propertyNames.map((name, i) => ({
    id: `demo-p${i}`, name, code: `DEMO-HYD-${101 + i}`, address: `${21 + i * 3}, ${['Madhapur', 'Gachibowli', 'Kondapur', 'Kukatpally', 'Hitech City'][i % 5]}, Hyderabad`,
    category: ['Co-living','Co-living','Women','Men','Men','Co-living','Co-living','Men','Women','Men'][i],
    description: `${name} offers comfortable shared living near Hyderabad's technology and education hubs. Spacious rooms, a dedicated caretaker and thoughtfully maintained common areas make settling in easy.`,
    rent: [7500, 9500, 6800, 8000, 5500, 11000, 8200, 9000, 7200, 4500][i], deposit: 5000, owned: i < 3, status: 'Approved', ac: i % 3 !== 1, food: i % 4 !== 3,
    amenities: ['Wi-Fi', 'Power backup', 'Washing machine', 'CCTV', 'Purified water', ...(i % 2 ? ['Lift'] : ['Gym', 'Study room'])],
    rules: 'Quiet hours: 10 PM – 7 AM. No smoking indoors. Visitors require approval. Give 30 days notice before checkout.',
    timings: 'Gate: 6 AM – 11 PM · Laundry: 7 AM – 9 PM · Gym: 6 AM – 10 PM', rating: 4.2 + i % 4 / 10,
    images: ['building', 'room', 'dining'].map(kind => new URL(`../assets/${kind}.svg`, import.meta.url).href),
    contactNumber: 'Demo contact unavailable', contactEmail: 'ravi@example.invalid', ownerName: 'Ravi Kumar', businessName: 'GreenNest Hospitality',
    propertyType: 'PG / Co-living', acMode: (i % 3 === 1 ? 'Non-AC' : 'AC') as 'AC'|'Non-AC', dailyRent: i % 3 === 0 ? 350 : undefined,
    sharingTypes: ['Single','Double','Triple','Four'], sharingRent: {Single: [7500,9500,6800,8000,5500,11000,8200,9000,7200,4500][i] + 3000,Double:[7500,9500,6800,8000,5500,11000,8200,9000,7200,4500][i],Triple:Math.round([7500,9500,6800,8000,5500,11000,8200,9000,7200,4500][i]*.85),Four:Math.round([7500,9500,6800,8000,5500,11000,8200,9000,7200,4500][i]*.7)},
    location: {area:'Hyderabad',city:'Hyderabad',state:'Telangana',pin:'500081'},
    safety: ['On-site caretaker','CCTV in common areas','Fire extinguishers','Emergency exits'],
    roomFacilities: ['Bed','Mattress','Wardrobe','Study table','Chair','Ceiling fan',i % 3 === 1?'Ceiling fan':'Air conditioning','Attached bathroom'],
    facilityTimings: { 'Main gate':{open:'06:00',close:'23:00'}, Laundry:{open:'07:00',close:'21:00'}, Gym:{open:'06:00',close:'22:00'} },
    foodOptions: {available:i%4!==3,type:'Vegetarian',breakfast:true,breakfastTime:'07:00–09:00',lunch:true,lunchTime:'12:00–14:00',dinner:true,dinnerTime:'19:00–21:00',carriage:false,items:['Idli','Dal','Vegetables','Curd'],weeklyMenu:{}},
    policies: {quietHours:'10 PM – 7 AM',gateRestrictions:'Gate closes at 11 PM',smoking:'No smoking indoors',alcohol:'Not permitted',visitors:'Visitor approval required',checkoutNotice:'30 days',refundPeriod:'7 days',customRules:''},
  }));
  const rooms = properties.slice(0, 3).flatMap((p, pi) => Array.from({ length: 20 }, (_, i) => ({ id: `demo-room-${pi}-${i}`, propertyId: p.id, floor: i < 10 ? 'First Floor' : 'Second Floor', number: `${i < 10 ? 1 : 2}${String(i % 10 + 1).padStart(2, '0')}`, beds: 2, rent: p.rent })));
  const floors = properties.slice(0, 3).flatMap(p => ['First Floor', 'Second Floor'].map((name, i) => ({ id: `demo-floor-${p.id}-${i}`, propertyId: p.id, name })));
  const beds: Bed[] = rooms.flatMap(room => {
    const floor = floors.find(item => item.propertyId === room.propertyId && item.name === room.floor)!;
    return Array.from({ length: room.beds }, (_, i) => ({
      id: `demo-bed-${room.id}-${i + 1}`, propertyId: room.propertyId, floorId: floor.id, roomId: room.id,
      number: i + 1, status: 'Available',
    }));
  });
  const first = ['Arjun', 'Aarav', 'Vihaan', 'Aditya', 'Sai', 'Rohan', 'Kiran', 'Nikhil', 'Ishaan', 'Varun', 'Ananya', 'Diya', 'Kavya', 'Meera', 'Sana', 'Priya'];
  const last = ['Kumar', 'Reddy', 'Sharma', 'Rao', 'Patel', 'Nair'];
  const tenants = Array.from({ length: 102 }, (_, i) => { const pi = Math.min(2, Math.floor(i / 32)); const room = rooms[pi * 20 + Math.floor(i % 32 / 2)]; return { id: `demo-t${i}`, name: `${pi === 2 ? ['Ananya','Diya','Kavya','Meera','Sana','Priya','Aditi','Nisha','Isha','Riya','Pooja','Sneha','Divya','Swati','Leela','Tara'][i % 16] : first[i % 16]} ${last[Math.floor(i / 16)] || 'Menon'}`, email: `resident${i + 1}@example.invalid`, propertyId: properties[pi].id, roomId: i < 96 ? room.id : '', bed: i < 96 ? i % 2 + 1 : 0, status: i < 96 ? 'Active' as const : i < 100 ? 'Pending' as const : 'Checked out' as const, joined: day(-90 - i), rent: i % 13 === 12 ? 350 : properties[pi].rent, deposit: 5000, daily: i % 13 === 12 }; });
  [tenants[0].roomId, tenants[26].roomId] = [tenants[26].roomId, tenants[0].roomId];
  [tenants[1].roomId, tenants[27].roomId] = [tenants[27].roomId, tenants[1].roomId];
  for (const tenant of tenants.filter(item => item.status === 'Active')) {
    const bed = beds.find(item => item.roomId === tenant.roomId && item.number === tenant.bed);
    if (bed) bed.status = 'Occupied';
  }
  const invoices = tenants.slice(0, 96).map((t, i) => ({ id: `demo-invoice-${i}`, tenantId: t.id, propertyId: t.propertyId, amount: t.daily ? 350 * 10 : t.rent, discount: i % 11 === 0 ? 250 : 0, due: day(i % 5 === 0 ? -5 : 5), start: day(-25), end: day(4), deadline: day(i % 5 === 0 ? -1 : 10) }));
  const payments = invoices.slice(0, 72).map((v, i) => ({ id: `demo-payment-${i}`, invoiceId: v.id, amount: i % 3 === 0 ? 2500 : v.amount - v.discount, method: ['Cash', 'UPI (simulated)', 'Bank transfer (simulated)'][i % 3], date: day(-i % 20), note: 'Sample rent collection' }));
  // A previous closed cycle preserves realistic invoice history without changing current balances.
  for (let i = 0; i < 24; i++) {
    const tenant = tenants[i];
    const invoice = {id: `demo-previous-${i}`, tenantId: tenant.id, propertyId: tenant.propertyId, amount: tenant.daily ? tenant.rent * 10 : tenant.rent, discount: 0, start: day(-60), end: day(-31), due: day(-55), deadline: day(-50)};
    invoices.push(invoice);
    payments.push({id: `demo-previous-payment-${i}`, invoiceId: invoice.id, amount: invoice.amount, method: 'Cash', date: day(-54), note: 'Previous cycle paid in full'});
  }
  const cats = role === 'owner' ? businessCategories : expenseCategories;
  const expenses = Array.from({ length: role === 'owner' ? 36 : 24 }, (_, i) => ({id: `demo-expense-${i}`, title: `${cats[i % cats.length]} · ${['weekly purchase', 'monthly bill', 'supplies'][i % 3]}`, category: cats[i % cats.length], amount: role === 'owner' ? 800 + i * 175 : 80 + i * 35, date: day(-i), propertyId: `demo-p${i % 3}`}));
  const records: Record<string, LocalRecord[]> = {};
  const add = (key: string, titles: string[], statuses: string[], description: string) => { records[key] = titles.map((title, i) => ({ id: `demo-${key}-${i}`, title, description, status: statuses[i % statuses.length], category: key, date: day(i % 3 - 1), propertyId: `demo-p${i % 3}`, tenantId: 'demo-t0', history: [`${day(-2)} · Created`] })); };
  add('parcels', ['Amazon · Study lamp', 'Flipkart · Headphones', 'Meesho · Linen set', 'Myntra · Clothing', 'Blue Dart · Books'], ['Expected', 'Received', 'Collected', 'Cancelled'], 'Order DEMO-204 · Tracking DEMO-PARCEL · Deliver to reception; please keep dry.');
  add('visitors', ['Anil Kumar', 'Deepa Rao', 'Suresh Nair', 'Lakshmi Reddy', 'Vikram Patel', 'Neha Sharma'], ['Pending', 'Approved', 'Rejected', 'Checked in', 'Checked out', 'Expired'], 'Family visit · 10:00 AM – 12:00 PM IST · Host: Arjun Kumar. No overnight stay.');
  records.visitors[2].response = 'Please choose a visit within reception hours.';
  records.visitors.forEach((record,index)=>{record.date=day([1,0,-1,0,-1,-2][index]);});
  add('complaints', ['Bathroom tap dripping', 'Wi-Fi intermittent on second floor', 'Laundry machine needs cleaning'], ['Open', 'In progress', 'Resolved'], 'Please arrange a convenient time for inspection. Available after 6 PM.');
  records.complaints[1].response = 'Technician assigned; expected this evening.';
  add('maintenance', ['Water purifier service', 'Replace corridor lights', 'Inspect inverter battery'], ['Assigned', 'Open', 'Resolved'], 'Routine upkeep scheduled with the property caretaker.');
  add('scheduled', ['Deep cleaning', 'Fire safety inspection', 'Water tank cleaning'], ['Scheduled', 'Completed'], 'Coordinate with staff and notify residents before starting.');
  add('notices', ['Weekend community breakfast', 'Water tank cleaning on Sunday', 'Quiet hours reminder'], ['Published'], 'Dear residents, please check the reception notice board for timings. Thank you for helping keep our community comfortable.');
  add('staff', ['Mohan Rao · Caretaker', 'Lakshmi Devi · Cook', 'Farhan Ali · Security', 'Sunita Reddy · Housekeeping'], ['Active'], 'Day shift · 7 AM – 3 PM · Contact via reception.');
  add('food', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], ['Published'], 'Breakfast 7–9 AM: Idli, sambar, tea. Lunch 12–2 PM: Rice, dal, vegetables, curd. Dinner 7–9 PM: Chapati, paneer curry, rice. Vegetarian alternatives available.');
  add('rules', ['Quiet hours', 'Visitor policy', 'Checkout notice', 'Common spaces'], ['Published'], 'Respect other residents, follow reception timings and maintain clean shared spaces. A 30-day checkout notice is required.');
  add('documents', ['Identity document · sample', 'Stay agreement · sample', 'Deposit acknowledgement · sample'], ['Verified'], 'DEMO DOCUMENT · No real identity information. Documents are simulated locally.');
  add('splits', ['Weekend groceries', 'Broadband top-up', 'Shared dinner'], ['Pending', 'Settled'], 'Shared equally with Kiran Rao and Nikhil Nair.');
  records.splits.forEach((r, i) => r.amount = 450 + i * 150);
  add('budgets', role==='owner'?['Electricity monthly budget','Groceries monthly budget']:['Food monthly budget','Travel monthly budget'], ['Active'], 'Monthly spending limit. Totals update with expense changes.');
  records.budgets.forEach((r,i)=>{r.category=(role==='owner'?['Electricity','Groceries']:['Food','Travel'])[i];r.amount=role==='owner'?15000:3000;r.date=day();});
  add('recurring', role==='owner'?['Internet service renewal','Cleaning supplies']:['Mobile data plan','Gym membership'], ['Active'], 'Monthly recurring sample expense. Record each occurrence explicitly.');
  records.recurring.forEach((r,i)=>{r.amount=role==='owner'?1200+i*300:399+i*200;r.category=role==='owner'?'Internet':'Other';r.date=day(5+i);});
  add('categories',['Community activities'],['Active'],'Custom category for shared community activities.');
  add('deposits', ['Arjun Kumar', 'Aarav Kumar', 'Vihaan Kumar', 'Aditya Kumar', 'Sai Kumar'], ['Collected', 'Pending', 'Partial', 'Refunded', 'Deducted'], 'Security deposit · refundable subject to checkout inspection.');
  records.deposits.forEach((r, i) => { r.tenantId = `demo-t${i}`; r.amount = [5000, 0, 2500, 0, 4500][i]; });
  add('reviews', ['Comfortable rooms and helpful staff', 'Great food and clean common areas', 'Convenient commute'], ['Published'], '4.5 / 5 · The caretaker responds quickly and the shared spaces are well maintained.');
  for (let i = 3; i < properties.length; i++) records.reviews.push({id:`demo-reviews-${i}`,title:['Helpful caretaker','Comfortable shared spaces','A convenient place to stay'][i % 3],description:`${properties[i].rating.toFixed(1)} / 5 · ${['The common kitchen is clean and well equipped.','The rooms are bright and there is a quiet study area.','Reception is helpful with deliveries and maintenance.'][i % 3]}`,status:'Published',category:'Review',date:day(-i),propertyId:properties[i].id,tenantId:'demo-t0',history:[`${day(-i)} · Published`]});
  add('referrals', ['Kiran Rao · joined', 'Meera Nair · invited', 'Aarav Reddy · eligible reward'], ['Completed', 'Pending', 'Approved'], 'Demo referral code DEMO-GREEN · Invite progress: 2 of 3. Rewards are simulated and cannot be redeemed.');
  add('location-requests', ['Madhapur address update', 'Kondapur landmark correction'], ['Pending', 'Approved'], 'Requested location correction for the sample listing; no external location lookup.');
  add('transfers', ['Arjun Kumar · quieter room', 'Kiran Kumar · second floor'], ['Pending', 'Approved'], 'Requested change to another available bed.');
  add('stay-conversion', ['Daily to monthly stay', 'Monthly stay extension'], ['Pending', 'Approved'], 'Proposed conversion effective next billing cycle.');
  add('checkout', ['Arjun Kumar · planned departure'], ['Pending'], 'Requested departure in 30 days. Deposit inspection pending.');
  add('support', ['How do I track a parcel?', 'How do rent receipts work?'], ['Answered'], 'Use the Parcels page to view delivery updates. Receipts are available in Payment History. Demo support stays on this device.');
  add('events', ['Hyderabad Founders Circle', 'Build Your First Startup', 'AI for Everyday Products', 'Founder Lessons Live', 'Understanding Angel Investment', 'Weekend Social Impact Hackathon', 'Business Development Studio', 'Pitch Your Next Idea'], ['Upcoming'], 'A fictional community session with practical exercises, networking and expert Q&A. Organizer: GreenNest Community. Venue: Demo Innovation Hall, Madhapur. Schedule: 10 AM welcome, 11 AM workshop, 1 PM networking. Free entry.');
  records.events.forEach((r, i) => { r.date = day(3 + i * 4); r.category = ['Networking', 'Workshop', 'Technology', 'Founder session', 'Investment', 'Hackathon', 'Business', 'Pitch'][i]; });
  records.events.forEach(r => r.image = new URL('../assets/event.svg', import.meta.url).href);
  add('local', ['FreshFold Laundry', 'GreenBasket Grocery', 'CarePlus Pharmacy', 'Maple Family Clinic', 'Saffron Kitchen', 'Morning Tiffin House', 'Urban Trim Salon', 'CityRide Transport', 'PocketFix Mobile Care', 'CycleCraft Bike Repair', 'Balance Fitness', 'Neighbourhood Books'], ['Open'], 'Fictional neighbourhood service · 9 AM – 9 PM · 4.6 / 5 rating · approximately 0.8 km away. Enquiries are simulated; no calls are placed.');
  records.local.forEach((r, i) => r.category = ['Laundry', 'Groceries', 'Medical', 'Clinic', 'Restaurant', 'Tiffin', 'Salon', 'Transport', 'Mobile repair', 'Bike repair', 'Gym', 'Books'][i]);
  records.local.forEach((r, i) => {r.image = properties[i % properties.length].images[i % 3];r.description = `${r.title} provides ${r.category.toLowerCase()} services for nearby residents. Open ${i % 2 ? '8 AM – 8 PM' : '9 AM – 9 PM'} · ${(4.2 + i % 5 / 10).toFixed(1)} / 5 rating · approximately ${(0.3 + i / 10).toFixed(1)} km. Fictional listing: enquiries are simulated.`;});
  add('requests', ['GreenNest stay · approved', 'UrbanStay enquiry · awaiting review', 'Maple Living application · withdrawn'], ['Approved', 'Pending', 'Cancelled'], 'Sample joining request with local identity documents and stay preferences.');
  records.requests.forEach((request, i) => { request.tenantId = i === 2 ? 'demo-t0' : `demo-t${100 + i}`; });
  // Personal service records all belong to Arjun's current property, never another host's room.
  for (const key of ['parcels','visitors','complaints','maintenance','checkout','transfers','stay-conversion']) records[key].forEach(r => {r.propertyId='demo-p0';});
  add('notifications', ['Rent reminder', 'Parcel received', 'Visitor approved', 'Complaint update', 'Community event', 'New joining request'], ['Unread', 'Read'], 'Open the related demo record for details.');
  records.notifications.forEach((r, i) => r.category = ['rent', 'parcels/demo-parcels-1', 'visitors/demo-visitors-1', 'complaints/demo-complaints-1', 'events/demo-events-0', role === 'owner' ? 'tenant-onboarding' : 'requests'][i]);
  return {version: 1, role, created: day(), profile: {name: role === 'tenant' ? 'Arjun Kumar' : 'Ravi Kumar', email: role === 'tenant' ? 'arjun@example.invalid' : 'ravi@example.invalid', mobile: 'Not callable · demo contact', business: 'GreenNest Hospitality'}, properties, floors, rooms, beds, selectedPropertyId: '', tenants, invoices, payments, expenses, records, saved: [], registrations: [], preferences: {theme: 'system', notifications: true, language: 'English', quickLinks: []}, rentRequests: [], transferRequests: [], conversionRequests: []};
}
