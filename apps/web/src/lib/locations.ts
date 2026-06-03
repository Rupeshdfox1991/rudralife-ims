// ============================================================================
// Static location dataset — Country / State / City.
//
// Purpose: drive cascading selectors on customer entry (Country → State → City)
// and seed future analytics that need to filter or group customers by location.
// India is the primary market — full list of 28 states + 8 UTs, with a curated
// list of major cities per state. Other countries are listed but their state/
// city lists are intentionally empty (free-text fallback) since they're not the
// active market yet — easy to populate later.
//
// City selectors render this as a `<datalist>` so the user gets type-ahead
// suggestions but can still type a city that isn't on the curated list —
// the dataset is a guide, not a hard constraint.
// ============================================================================

export const DEFAULT_COUNTRY = 'India'

/** Country dropdown — India first, then a sensible global set. */
export const COUNTRIES: readonly string[] = Object.freeze([
  'India',
  'United States',
  'United Kingdom',
  'Canada',
  'Australia',
  'United Arab Emirates',
  'Singapore',
  'Malaysia',
  'Nepal',
  'Bhutan',
  'Sri Lanka',
  'Bangladesh',
  'Thailand',
  'Indonesia',
  'Hong Kong',
  'Mauritius',
  'New Zealand',
  'Germany',
  'France',
  'Other',
])

/** Indian states + Union Territories. Sorted alphabetically. */
export const INDIAN_STATES: readonly string[] = Object.freeze([
  // States (28)
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  // Union Territories (8)
  'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
])

/**
 * Curated city list per Indian state — covers major metros, state capitals,
 * and well-known cities. Not exhaustive (a billing person can still type any
 * city not listed here). Sorted alphabetically per state for predictable UX.
 */
export const INDIAN_CITIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'Andhra Pradesh': ['Anantapur', 'Eluru', 'Guntur', 'Kakinada', 'Kurnool', 'Nellore', 'Rajahmundry', 'Tirupati', 'Vijayawada', 'Visakhapatnam'],
  'Arunachal Pradesh': ['Itanagar', 'Naharlagun', 'Pasighat', 'Tawang', 'Ziro'],
  'Assam': ['Dibrugarh', 'Dispur', 'Guwahati', 'Jorhat', 'Nagaon', 'Silchar', 'Tezpur', 'Tinsukia'],
  'Bihar': ['Bhagalpur', 'Bihar Sharif', 'Darbhanga', 'Gaya', 'Muzaffarpur', 'Patna', 'Purnia'],
  'Chhattisgarh': ['Bilaspur', 'Bhilai', 'Durg', 'Korba', 'Raigarh', 'Raipur'],
  'Goa': ['Margao', 'Mapusa', 'Panaji', 'Ponda', 'Vasco da Gama'],
  'Gujarat': ['Ahmedabad', 'Anand', 'Bhavnagar', 'Gandhinagar', 'Jamnagar', 'Junagadh', 'Rajkot', 'Surat', 'Vadodara', 'Vapi'],
  'Haryana': ['Ambala', 'Faridabad', 'Gurugram', 'Hisar', 'Karnal', 'Panchkula', 'Panipat', 'Rohtak'],
  'Himachal Pradesh': ['Chamba', 'Dharamshala', 'Manali', 'Mandi', 'Shimla', 'Solan'],
  'Jharkhand': ['Bokaro', 'Deoghar', 'Dhanbad', 'Hazaribagh', 'Jamshedpur', 'Ranchi'],
  'Karnataka': ['Bangalore', 'Belgaum', 'Davanagere', 'Gulbarga', 'Hubli', 'Mangalore', 'Mysore', 'Shimoga', 'Tumkur'],
  'Kerala': ['Alappuzha', 'Kannur', 'Kochi', 'Kollam', 'Kottayam', 'Kozhikode', 'Palakkad', 'Thiruvananthapuram', 'Thrissur'],
  'Madhya Pradesh': ['Bhopal', 'Gwalior', 'Indore', 'Jabalpur', 'Rewa', 'Sagar', 'Satna', 'Ujjain'],
  'Maharashtra': ['Ahmednagar', 'Aurangabad', 'Jalgaon', 'Kolhapur', 'Mumbai', 'Nagpur', 'Nashik', 'Pune', 'Sangli', 'Solapur', 'Thane'],
  'Manipur': ['Bishnupur', 'Churachandpur', 'Imphal', 'Thoubal', 'Ukhrul'],
  'Meghalaya': ['Jowai', 'Nongstoin', 'Shillong', 'Tura'],
  'Mizoram': ['Aizawl', 'Champhai', 'Lunglei', 'Saiha'],
  'Nagaland': ['Dimapur', 'Kohima', 'Mokokchung', 'Tuensang', 'Wokha'],
  'Odisha': ['Berhampur', 'Bhubaneswar', 'Cuttack', 'Puri', 'Rourkela', 'Sambalpur'],
  'Punjab': ['Amritsar', 'Bathinda', 'Jalandhar', 'Ludhiana', 'Mohali', 'Pathankot', 'Patiala'],
  'Rajasthan': ['Ajmer', 'Alwar', 'Bikaner', 'Jaipur', 'Jodhpur', 'Kota', 'Sikar', 'Udaipur'],
  'Sikkim': ['Gangtok', 'Gyalshing', 'Mangan', 'Namchi'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Erode', 'Madurai', 'Salem', 'Tiruchirappalli', 'Tirunelveli', 'Vellore'],
  'Telangana': ['Hyderabad', 'Karimnagar', 'Khammam', 'Nizamabad', 'Warangal'],
  'Tripura': ['Agartala', 'Dharmanagar', 'Kailashahar', 'Udaipur'],
  'Uttar Pradesh': ['Agra', 'Aligarh', 'Allahabad', 'Bareilly', 'Ghaziabad', 'Gorakhpur', 'Kanpur', 'Lucknow', 'Meerut', 'Moradabad', 'Noida', 'Varanasi'],
  'Uttarakhand': ['Dehradun', 'Haldwani', 'Haridwar', 'Nainital', 'Rishikesh', 'Roorkee'],
  'West Bengal': ['Asansol', 'Bardhaman', 'Durgapur', 'Howrah', 'Kolkata', 'Siliguri'],
  'Andaman and Nicobar Islands': ['Port Blair'],
  'Chandigarh': ['Chandigarh'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Daman', 'Diu', 'Silvassa'],
  'Delhi': ['Delhi', 'New Delhi'],
  'Jammu and Kashmir': ['Anantnag', 'Baramulla', 'Jammu', 'Srinagar', 'Udhampur'],
  'Ladakh': ['Kargil', 'Leh'],
  'Lakshadweep': ['Kavaratti'],
  'Puducherry': ['Karaikal', 'Mahe', 'Puducherry', 'Yanam'],
})

/** All known states for the chosen country. India full list; other countries return [] so the UI falls back to free-text. */
export function statesFor(country: string | undefined): readonly string[] {
  if (!country || country === 'India') return INDIAN_STATES
  return []
}

/** Suggested cities for the chosen state (within India). Empty array → free-text fallback. */
export function citiesFor(country: string | undefined, state: string | undefined): readonly string[] {
  if ((!country || country === 'India') && state) return INDIAN_CITIES[state] ?? []
  return []
}
