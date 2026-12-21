/* Self Drive Quotation Calculator - shared calculation core.
   No dependencies. Exposed as window.RentalCalc (or CommonJS module). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RentalCalc = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  function toDate(value) {
    if (value instanceof Date) {
      return isNaN(value.getTime()) ? null : value;
    }
    if (value === null || value === undefined || value === '') return null;
    var d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Lenient numeric coercion for display formatting (unparseable -> 0). */
  function num(value) {
    var n = typeof value === 'number' ? value : parseFloat(value);
    return isFinite(n) ? n : 0;
  }

  /* Strict parse: returns NaN when empty/non-numeric, so missing input can be
     told apart from an explicit 0. */
  function rawNum(value) {
    if (value === null || value === undefined) return NaN;
    if (typeof value === 'number') return isFinite(value) ? value : NaN;
    var s = String(value).trim();
    if (s === '') return NaN;
    var n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }

  /* Monetary input: never negative, missing/invalid -> 0. */
  function money(value) {
    var n = rawNum(value);
    return isFinite(n) ? Math.max(0, n) : 0;
  }

  /* Core billing rules (PRD section 4, F3-F5):
     totalHours      = ceil(return - pickup)
     days            = max(1, floor(totalHours / 24))
     includedHours   = days * 24
     extraHours      = totalHours - includedHours  (never below 0)
     rental          = days * ratePerDay
     extraHourCharge = extraHours * extraHourRate
     totalRental     = rental + extraHourCharge
     discount        = amount, or percent of totalRental, capped at totalRental
     payable         = totalRental - discount + deposit - token
     Validation: both dates required; return must be after pickup; the day rate
     must be a number; the extra-hour rate is required only when extra hours
     apply. Negative amounts are clamped to 0. */
  function compute(input) {
    input = input || {};

    var pickup = toDate(input.pickup);
    var ret = toDate(input.return);
    var error = null;
    var totalHours = 0;

    if (!pickup || !ret) {
      error = 'Enter both pickup and return date/time.';
    } else if (ret.getTime() <= pickup.getTime()) {
      error = 'Return date/time must be after the pickup date/time.';
    } else {
      totalHours = Math.ceil((ret.getTime() - pickup.getTime()) / 3600000);
    }

    var days = Math.max(1, Math.floor(totalHours / 24));
    var includedHours = days * 24;
    var extraHours = Math.max(0, totalHours - includedHours);

    var ratePerDay = money(input.ratePerDay);
    var extraHourRate = money(input.extraHourRate);
    var kmPerDay = money(input.kmPerDay);
    var includedKM = money(input.includedKM);
    if (!includedKM && kmPerDay > 0 && days > 0) {
      includedKM = kmPerDay * days;
    }
    var extraKMRate = money(input.extraKMRate);
    var token = money(input.token);
    var deposit = money(input.deposit);
    var deliveryCharges = money(input.deliveryCharges);
    var washingCharges = money(input.washingCharges);

    if (!error) {
      if (!isFinite(rawNum(input.ratePerDay))) {
        error = 'Enter a valid rate per day.';
      } else if (extraHours > 0 && !isFinite(rawNum(input.extraHourRate))) {
        error = 'Enter a valid extra hour rate.';
      }
    }

    var rental = ratePerDay * days;
    var extraHourCharge = extraHours * extraHourRate;
    var totalRental = rental + extraHourCharge;
    var grossRental = totalRental;

    var discountType = input.discountType === 'percent' ? 'percent' : 'amount';
    var discountValue = money(input.discountValue);
    var discount = discountType === 'percent'
      ? totalRental * Math.min(100, discountValue) / 100
      : discountValue;
    discount = Math.round(Math.max(0, Math.min(totalRental, discount)));

    var netRental = Math.max(0, grossRental - discount);
    var totalPayableAmount = netRental + deposit + deliveryCharges + washingCharges;
    var balanceDue = Math.max(0, totalPayableAmount - token);
    var payable = balanceDue;

    return {
      error: error,
      totalHours: totalHours,
      days: days,
      includedHours: includedHours,
      extraHours: extraHours,
      ratePerDay: ratePerDay,
      extraHourRate: extraHourRate,
      kmPerDay: kmPerDay || (days > 0 && includedKM > 0 ? Math.round(includedKM / days) : 300),
      includedKM: includedKM,
      extraKMRate: extraKMRate,
      rental: rental,
      extraHourCharge: extraHourCharge,
      totalRental: totalRental,
      grossRental: grossRental,
      discountType: discountType,
      discountValue: discountValue,
      discount: discount,
      netRental: netRental,
      deposit: deposit,
      token: token,
      deliveryCharges: deliveryCharges,
      washingCharges: washingCharges,
      totalPayableAmount: totalPayableAmount,
      balanceDue: balanceDue,
      payable: payable
    };
  }

  /* Indian rupee formatting, e.g. 4500 -> "₹4,500" */
  function formatINR(value) {
    var v = num(value);
    var sign = v < 0 ? '-' : '';
    return sign + '\u20B9' + Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  /* "14 October 2026 | 03:00 PM" (12-hour clock) */
  function formatDateTime(value) {
    var d = toDate(value);
    if (!d) return '';
    var h = d.getHours();
    var ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    var hh = (h < 10 ? '0' : '') + h;
    var mm = (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' | ' + hh + ':' + mm + ' ' + ampm;
  }

  /* "2026-10-14" -> "14 October 2026" (timezone-safe) */
  function formatDateOnly(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value));
    if (!m) return '';
    return (+m[3]) + ' ' + MONTHS[(+m[2]) - 1] + ' ' + (+m[1]);
  }

  var DIVIDER = '\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501';

  function plural(n, unit) {
    return n + ' ' + unit + (n === 1 ? '' : 's');
  }

  /* "3 Days 5 Hours" (0 extra hours -> just the days). */
  function formatDuration(days, extraHours) {
    var parts = [];
    if (days > 0) parts.push(plural(days, 'Day'));
    if (extraHours > 0) parts.push(plural(extraHours, 'Hour'));
    if (!parts.length) parts.push('0 Hours');
    return parts.join(' ');
  }

  function termLines(inputs, calc) {
    var text = (inputs.terms || '')
      .replace(/\{deposit\}/g, formatINR(calc.deposit))
      .replace(/\{includedKM\}/g, calc.includedKM)
      .replace(/\{extraKMRate\}/g, formatINR(calc.extraKMRate))
      .replace(/\{extraHourRate\}/g, formatINR(calc.extraHourRate))
      .replace(/\{rate\}/g, formatINR(calc.ratePerDay));
    return text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  }

  /* Single source of truth for the quotation content: which sections and rows
     exist, and their values. Both the plain-text and the HTML renderers read
     this view, so the layout rules (and the omit-when-zero conditions) live in
     exactly one place. */
  function buildView(inputs, calc) {
    var customer = [];
    if (inputs.customerName) customer.push({ label: 'Customer Name', value: inputs.customerName });
    if (inputs.quotationDate) customer.push({ label: 'Quotation Date', value: formatDateOnly(inputs.quotationDate) });
    if (inputs.validity) customer.push({ label: 'Quotation Validity', value: inputs.validity });

    var gross = calc.grossRental != null ? calc.grossRental : calc.totalRental;
    var net = calc.netRental != null ? calc.netRental : (calc.totalRental - calc.discount);
    var totalPayableAmt = calc.totalPayableAmount != null ? calc.totalPayableAmount : (net + calc.deposit + calc.deliveryCharges + calc.washingCharges);
    var balDue = calc.balanceDue != null ? calc.balanceDue : calc.payable;
    var pct = calc.discountType === 'percent' ? ' (' + calc.discountValue + '%)' : '';

    var extraHoursLabel = calc.extraHours > 0
      ? '2. Extra Hours (' + calc.extraHours + ' \u00D7 ' + formatINR(calc.extraHourRate) + ')'
      : (calc.extraHourRate > 0 ? '2. Extra Hours (0 \u00D7 ' + formatINR(calc.extraHourRate) + ')' : '2. Extra Hours (0 hrs)');

    var charges = [
      { label: '1. Rental Charges (' + formatINR(calc.ratePerDay) + ' \u00D7 ' + calc.days + ' Days)', value: formatINR(calc.rental) },
      { label: extraHoursLabel, value: formatINR(calc.extraHourCharge) },
      { label: '3. Gross Rental Amount', value: formatINR(gross), bold: true },
      { label: '4. Less: Offer / Discount' + (calc.discount > 0 ? pct : ''), value: '\u2212' + formatINR(calc.discount), credit: true },
      { label: '5. Net Rental Amount', value: formatINR(net), bold: true },
      { label: '6. Add: Refundable Security Deposit', value: '+' + formatINR(calc.deposit) }
    ];

    if (calc.deliveryCharges > 0) {
      charges.push({ label: '+ Add: Delivery Charges', value: '+' + formatINR(calc.deliveryCharges) });
    }
    if (calc.washingCharges > 0) {
      charges.push({ label: '+ Add: Car Washing Charges', value: '+' + formatINR(calc.washingCharges) });
    }

    charges.push({ label: '7. Total Payable Amount', value: formatINR(totalPayableAmt), bold: true });
    charges.push({ label: '8. Less: Token / Advance Received', value: '\u2212' + formatINR(calc.token), credit: true });
    charges.push({ label: '9. Balance Due', value: formatINR(balDue), bold: true, highlight: true });

    var vehRows = [
        { label: 'Vehicle', value: inputs.vehName }
    ];
    if (inputs.vehReg) vehRows.push({ label: 'Car Number / Reg.', value: inputs.vehReg });
    if (inputs.vehTransmission) vehRows.push({ label: 'Transmission', value: inputs.vehTransmission });
    vehRows.push({ label: 'Fuel Type', value: inputs.vehFuel });
    vehRows.push({ label: 'Rental Type', value: inputs.vehType || 'Self Drive' });
    vehRows.push({ label: 'Seating Capacity', value: inputs.vehSeats });

    var sections = [
      { title: '\uD83D\uDE98 VEHICLE DETAILS', rows: vehRows },
      { title: '\uD83D\uDCC5 TRIP SCHEDULE', gap: true, rows: [
        { label: '\uD83D\uDFE2 Pickup', value: formatDateTime(inputs.pickup), labelBold: true },
        { label: '\uD83D\uDD34 Return', value: formatDateTime(inputs.return), labelBold: true },
        { label: '\uD83D\uDCCD Delivery Location', value: inputs.deliveryLocation || 'Office / Self Pickup', labelBold: true }
      ] },
      { title: '\u23F3 RENTAL DURATION', rows: [
        { label: 'Total Duration', value: formatDuration(calc.days, calc.extraHours), bold: true },
        { label: 'Total Rental Days', value: plural(calc.days, 'Day') },
        { label: 'Extra Hours', value: calc.extraHours > 0 ? plural(calc.extraHours, 'Hour') : 'Nil' }
      ] },
      { title: '\uD83D\uDEE3\uFE0F KM PACKAGE', rows: [
        { label: 'Included KM Limit', value: calc.includedKM > 0 ? (calc.kmPerDay > 0 && calc.days > 0 && calc.includedKM === calc.kmPerDay * calc.days ? calc.includedKM + ' KM (' + calc.kmPerDay + ' KM/day \u00D7 ' + calc.days + ' Days)' : calc.includedKM + ' KM') : 'Unlimited' },
        { label: 'Extra KM Charges', value: formatINR(calc.extraKMRate) + ' Per KM' },
        { label: 'Extra Hour Charges', value: formatINR(calc.extraHourRate) + ' Per Hour' }
      ] },
      { title: '\uD83D\uDCB0 CHARGES BREAKDOWN', gap: true, rows: charges }
    ];

    if (customer.length) {
      sections.unshift({ title: '\uD83E\uDDFE CUSTOMER DETAILS', gap: false, rows: customer });
    }

    return {
      bizName: inputs.bizName || 'SHREE SELF DRIVING & CAR RENTAL SERVICE',
      sub: inputs.vehType || 'Self Drive',
      validity: inputs.validity || '24 Hours',
      notes: (inputs.quoteNotes || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean),
      sections: sections,
      payable: { label: '9. BALANCE DUE AT HANDOVER', value: formatINR(balDue) },
      termsTitle: '\uD83D\uDCCC TERMS & CONDITIONS',
      terms: termLines(inputs, calc),
      phone: '9768010603'
    };
  }

  /* WhatsApp & WhatsApp Business-formatted quotation text. */
  function buildText(view) {
    var L = [];
    L.push('\uD83D\uDE97 *' + (view.bizName || 'SHREE SELF DRIVING & CAR RENTAL SERVICE').toUpperCase() + '*');
    L.push('*' + (view.sub || 'SELF DRIVE').toUpperCase() + ' CAR RENTAL QUOTATION*');
    if (view.validity) {
      L.push('\u23F0 *Quotation Validity:* ' + view.validity);
    }
    L.push('\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501');

    view.sections.forEach(function (sec) {
      L.push('');
      L.push('*' + sec.title + '*');
      sec.rows.forEach(function (r) {
        var isNumbered = /^\d+\./.test(r.label);
        if (isNumbered) {
          if (r.bold) {
            L.push(r.label + ': *' + r.value + '*');
          } else {
            L.push(r.label + ': ' + r.value);
          }
        } else {
          if (r.bold) {
            L.push('\u2022 *' + r.label + ': ' + r.value + '*');
          } else if (r.credit) {
            L.push('\u2022 *' + r.label + ':* ~' + r.value + '~');
          } else {
            L.push('\u2022 *' + r.label + ':* ' + r.value);
          }
        }
      });
    });

    L.push('');
    L.push('\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501');
    L.push('\u2705 *' + view.payable.label + ': ' + view.payable.value + '*');
    L.push('\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501');

    if (view.notes && view.notes.length) {
      L.push('');
      L.push('\uD83D\uDCDD *IMPORTANT NOTES & INSTRUCTIONS:*');
      view.notes.forEach(function (n) { L.push('\u2022 ' + n); });
    }

    L.push('');
    L.push('*' + view.termsTitle + '*');
    view.terms.forEach(function (t) { L.push('\u2022 ' + t); });

    L.push('');
    L.push('\uD83D\uDE4F *Thank you for choosing ' + view.bizName + '!*');
    L.push('Have a safe and comfortable drive! \uD83D\uDE97');
    return L.join('\n');
  }

  /* Single Canonical Source of Truth for Fleet & Delivery Points Across Entire Suite */
  /* Synced directly from https://shreeselfdriving.in/ */
  var VEH_STORAGE_KEY = 'sdr-vehicles';
  var VEH_DELETED_KEY = 'sdr-vehicles-deleted';
  var VEH_VERSION_KEY = 'sdr-fleet-version';
  var FLEET_VERSION = '20261221_shreeselfdriving_17_v4';
  var LOC_STORAGE_KEY = 'sdr-delivery-points';

  var DEFAULT_FLEET = [
    {
      id: 'baleno-facelift-8071',
      name: 'BALENO FACELIFT',
      regNo: '8071',
      segment: 'Sedan',
      year: '2026 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2499',
      extraHourRate: '100',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '9',
      token: '0',
      deposit: '4000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/Kmt8fM02UuW4yXWDqU73qWVKSgUVlIr7Cgd1DOEG.jpg'
    },
    {
      id: 'exter-sx-4045',
      name: 'Exter SX',
      regNo: '4045',
      segment: 'SUV',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2300',
      extraHourRate: '100',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '8',
      token: '0',
      deposit: '4000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/cJKmJIXZwUFA1tFAUvFyb1nWrZmA1JFFZDTNOgkr.png'
    },
    {
      id: 'hyundai-aura-5683',
      name: 'Hyundai Aura Hy-CNG (T-Permit)',
      regNo: '5683',
      segment: 'Sedan',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2000',
      extraHourRate: '83',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '12',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/0mmND4UUx1alhjuofmbEjZd7sx4UKIaPGQVWxcUc.png'
    },
    {
      id: 'hyundai-exter-hx4-2343',
      name: 'Hyundai Exter HX4',
      regNo: '2343',
      segment: 'SUV',
      year: '2026 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2300',
      extraHourRate: '100',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '8',
      token: '0',
      deposit: '4000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/04TJZr2A334KUpbkOTEAyf68zzJbiX7liCb4KbeV.png'
    },
    {
      id: 'hyundai-venue-diesel-7227',
      name: 'Hyundai Venue Diesel',
      regNo: '7227',
      segment: 'MPV',
      year: '2025 Model',
      fuel: 'Diesel',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2800',
      extraHourRate: '150',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '10',
      token: '0',
      deposit: '5000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/GHNCb6pOF0CxmHf0QAjsd71s9pBRGOyB9SIXJKlY.png'
    },
    {
      id: 'hyundai-verna-0663',
      name: 'Hyundai Verna Fluidic 4th Gen',
      regNo: '0663',
      segment: 'Sedan',
      year: '2016 Model',
      fuel: 'Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '1500',
      extraHourRate: '63',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '12',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/MeBXCwLlANHnAtcA8DWQoRfEK68JAjGOCtWxXIRK.png'
    },
    {
      id: 'innova-crysta-5373',
      name: 'Innova Crysta',
      regNo: '5373',
      segment: 'MPV',
      year: '2025 Model',
      fuel: 'Diesel',
      transmission: 'Manual',
      seats: '7 Seater',
      ratePerDay: '4500',
      extraHourRate: '188',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '15',
      token: '0',
      deposit: '3000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/1gzhMQyBv7y2GcqmwNtkBnSwQ83RCU1aCUGs3PZc.png'
    },
    {
      id: 'ertiga-vxi-3262',
      name: 'Maruti Suzuki Ertiga CNG/PETROL VXI',
      regNo: '3262',
      segment: 'MPV',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '7 Seater',
      ratePerDay: '3000',
      extraHourRate: '125',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '15',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/WkGgFWEpe8ifSogyg1UTMHaR8dFKq45SfoNDotJ5.png'
    },
    {
      id: 'ertiga-vxi-5499',
      name: 'Maruti Suzuki Ertiga CNG/PETROL VXI',
      regNo: '5499',
      segment: 'MPV',
      year: '2021 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '7 Seater',
      ratePerDay: '2500',
      extraHourRate: '104',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '10',
      token: '0',
      deposit: '5000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/epV1Cuu59DnVrhsL23QhbXv7DKS2PhAtEHMsJZFv.png'
    },
    {
      id: 'ertiga-vxi-7856',
      name: 'Maruti Suzuki Ertiga CNG/PETROL VXI',
      regNo: '7856',
      segment: 'MPV',
      year: '2026 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '7 Seater',
      ratePerDay: '3000',
      extraHourRate: '125',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '10',
      token: '0',
      deposit: '5000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/YhaSx003RaJ6RQSeSKPerD6lqWg5V0SsJ6gu8y6z.png'
    },
    {
      id: 'ertiga-vxi-8166',
      name: 'Maruti Suzuki Ertiga CNG/PETROL VXI',
      regNo: '8166',
      segment: 'MPV',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Auto',
      seats: '7 Seater',
      ratePerDay: '3000',
      extraHourRate: '125',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '15',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/sqqgwhIPEXvvTTLnTDdA9jYKyjdLWzgIPsniAN20.png'
    },
    {
      id: 'ertiga-vxi-8258',
      name: 'Maruti Suzuki Ertiga CNG/PETROL VXI',
      regNo: '8258',
      segment: 'MPV',
      year: '2026 Model',
      fuel: 'Hybrid (Petrol + Electric)',
      transmission: 'Manual',
      seats: '7 Seater',
      ratePerDay: '3000',
      extraHourRate: '125',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '15',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/AtlPyjzTkEXgAn1SD5QmEAekO5GAfV1EPKiSHP7G.png'
    },
    {
      id: 'swift-cng-2738',
      name: 'Swift CNG / Petrol Advance 2026',
      regNo: '2738',
      segment: 'Sedan',
      year: '2026 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2400',
      extraHourRate: '100',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '12',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/n7hQ9VoCYRWgoM9rGW7v89seBGafD71VdHRadACY.png'
    },
    {
      id: 'swift-dizer-6365',
      name: 'Swift Dizer',
      regNo: '6365',
      segment: 'Sedan',
      year: '2024 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2400',
      extraHourRate: '100',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '12',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/H5cpSNrGzi4hzGyIkr87QyZr5aFuXTJmsfM4Wmkf.png'
    },
    {
      id: 'wagonr-lxi-0362',
      name: 'WagonR CNG/ PETROL LXI 2025',
      regNo: '0362',
      segment: 'Hatchback',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2000',
      extraHourRate: '83',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '10',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/dZT407xSfyk5mFdMjPEPPw2dJv5QUyMVpthO2whX.jpg'
    },
    {
      id: 'wagonr-lxi-7364',
      name: 'WagonR CNG/ PETROL LXI 2025',
      regNo: '7364',
      segment: 'Hatchback',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2000',
      extraHourRate: '83',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '7',
      token: '0',
      deposit: '4000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/K5UcvpDrkFsbTGpuaDyrWTJFc81SCN2zN1rQLWrK.png'
    },
    {
      id: 'wagonr-vxi-7065',
      name: 'WagonR CNG/ PETROL VXI 2025',
      regNo: '7065',
      segment: 'Hatchback',
      year: '2025 Model',
      fuel: 'CNG / Petrol',
      transmission: 'Manual',
      seats: '5 Seater',
      ratePerDay: '2000',
      extraHourRate: '83',
      kmPerDay: '300',
      includedKM: '',
      extraKMRate: '10',
      token: '0',
      deposit: '2000',
      deliveryCharges: '0',
      washingCharges: '0',
      image: 'https://shreeselfdriving.in/storage/vehicles/tKqnl4EBiiYUUuy8vZCry7pZH25QeQDZgmHpDuHE.png'
    }
  ];

  var DEFAULT_DELIVERY_POINTS = [
    'Office / Self Pickup (Khanda Colony, Panvel)',
    'Panvel Railway Station',
    'Bhoomi Landmark, Sector 17, Khanda Colony, Panvel',
    'Chhatrapati Shivaji Maharaj International Airport (T1 / T2)',
    'Navi Mumbai (Vashi / Belapur / Kharghar)',
    'Customer Doorstep Delivery'
  ];

  function cloneVehicle(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function normalizeVehicle(veh, fallbackId) {
    var name = String((veh && veh.name) || '').trim();
    return {
      id: (veh && veh.id) ? String(veh.id).trim() : (fallbackId || ('veh_' + Date.now() + '_' + Math.floor(Math.random() * 1000))),
      name: name,
      regNo: String((veh && veh.regNo) || '').trim(),
      segment: String((veh && veh.segment) || '').trim(),
      year: String((veh && veh.year) || '').trim(),
      fuel: String((veh && veh.fuel) || 'Petrol').trim(),
      transmission: String((veh && veh.transmission) || 'Manual').trim(),
      seats: String((veh && veh.seats) || '5 Seater').trim(),
      ratePerDay: String(veh && veh.ratePerDay != null ? veh.ratePerDay : '0').trim(),
      extraHourRate: String(veh && veh.extraHourRate != null ? veh.extraHourRate : '0').trim(),
      kmPerDay: String(veh && veh.kmPerDay != null && veh.kmPerDay !== '' ? veh.kmPerDay : '300').trim(),
      includedKM: String((veh && veh.includedKM) || '').trim(),
      extraKMRate: String(veh && veh.extraKMRate != null ? veh.extraKMRate : '0').trim(),
      token: String(veh && veh.token != null && veh.token !== '' ? veh.token : '0').trim(),
      deposit: String(veh && veh.deposit != null ? veh.deposit : '0').trim(),
      deliveryCharges: String(veh && veh.deliveryCharges != null ? veh.deliveryCharges : '0').trim(),
      washingCharges: String(veh && veh.washingCharges != null ? veh.washingCharges : '0').trim(),
      image: String((veh && veh.image) || '').trim()
    };
  }

  function clearDeletedMarker(id, name, regNo) {
    try {
      if (typeof localStorage !== 'undefined') {
        var delRaw = localStorage.getItem(VEH_DELETED_KEY);
        if (delRaw) {
          var delList = JSON.parse(delRaw);
          if (Array.isArray(delList)) {
            var nLow = (name || '').toLowerCase();
            var rLow = (regNo || '').toLowerCase();
            delList = delList.filter(function (d) {
              if (id && d === id) return false;
              if (rLow && d === ('reg:' + rLow)) return false;
              if (!rLow && nLow && d === nLow) return false;
              return true;
            });
            localStorage.setItem(VEH_DELETED_KEY, JSON.stringify(delList));
          }
        }
      }
    } catch (e) {}
  }

  function normalizeRegKey(regNo) {
    return String(regNo || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function dedupeFleet(list) {
    if (!Array.isArray(list)) return [];
    var seenIds = {};
    var seenRegs = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (!v || !v.name) continue;
      var idKey = v.id ? String(v.id).trim().toLowerCase() : '';
      var regKey = normalizeRegKey(v.regNo);
      if (idKey && seenIds[idKey]) continue;
      if (regKey && seenRegs[regKey]) continue;
      if (idKey) seenIds[idKey] = true;
      if (regKey) seenRegs[regKey] = true;
      out.push(v);
    }
    return out;
  }

  function loadFleet() {
    var stored = null;
    var deletedIds = [];
    var storedVersion = null;
    try {
      if (typeof localStorage !== 'undefined') {
        storedVersion = localStorage.getItem(VEH_VERSION_KEY);
        var raw = localStorage.getItem(VEH_STORAGE_KEY);
        if (raw) stored = JSON.parse(raw);
        var delRaw = localStorage.getItem(VEH_DELETED_KEY);
        if (delRaw) deletedIds = JSON.parse(delRaw) || [];
      }
    } catch (e) {}

    // One-time migration from legacy dummy fleet (MH 46 BV 1001..1006) to live shreeselfdriving.in fleet
    if (storedVersion !== FLEET_VERSION) {
      var fresh = DEFAULT_FLEET.map(cloneVehicle);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(VEH_VERSION_KEY, FLEET_VERSION);
          localStorage.removeItem(VEH_DELETED_KEY);
        }
      } catch (e) {}
      saveFleet(fresh, true);
      return fresh;
    }

    if (!Array.isArray(stored) || stored.length === 0) {
      if (!Array.isArray(deletedIds) || deletedIds.length === 0) {
        var init = DEFAULT_FLEET.map(cloneVehicle);
        saveFleet(init, true);
        return init;
      }
      return [];
    }

    var unique = dedupeFleet(stored);
    if (unique.length !== stored.length) {
      saveFleet(unique, true);
    }
    return unique;
  }

  var isSyncingFleet = false;
  function saveFleet(list, silent) {
    var unique = dedupeFleet(list);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VEH_STORAGE_KEY, JSON.stringify(unique));
        localStorage.setItem(VEH_VERSION_KEY, FLEET_VERSION);
        if (!silent && !isSyncingFleet && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          isSyncingFleet = true;
          try {
            window.dispatchEvent(new CustomEvent('sdr-fleet-updated', { detail: unique }));
          } finally {
            isSyncingFleet = false;
          }
        }
      }
    } catch (e) {}
  }

  function deleteVehicle(id) {
    if (!id) return false;
    var list = loadFleet();
    var target = list.find(function (v) { return v.id === id; });
    if (!target) return false;

    var filtered = list.filter(function (v) { return v.id !== id; });

    try {
      if (typeof localStorage !== 'undefined') {
        var delRaw = localStorage.getItem(VEH_DELETED_KEY);
        var delList = delRaw ? JSON.parse(delRaw) : [];
        if (!Array.isArray(delList)) delList = [];
        if (delList.indexOf(id) === -1) delList.push(id);
        if (target.regNo && delList.indexOf('reg:' + target.regNo.toLowerCase()) === -1) {
          delList.push('reg:' + target.regNo.toLowerCase());
        }
        localStorage.setItem(VEH_DELETED_KEY, JSON.stringify(delList));
      }
    } catch (e) {}

    saveFleet(filtered);
    return true;
  }

  function addVehicle(veh) {
    if (!veh || !veh.name) return null;
    var fullVeh = normalizeVehicle(veh, veh.id || ('veh_' + Date.now()));
    if (!fullVeh.name) return null;

    var list = loadFleet();
    var targetIdKey = String(fullVeh.id).trim().toLowerCase();
    var targetRegKey = normalizeRegKey(fullVeh.regNo);
    var existing = list.find(function (v) {
      if (v.id && String(v.id).trim().toLowerCase() === targetIdKey) return true;
      if (targetRegKey && normalizeRegKey(v.regNo) === targetRegKey) return true;
      return false;
    });
    if (existing) {
      return existing;
    }

    clearDeletedMarker(fullVeh.id, fullVeh.name, fullVeh.regNo);
    list.push(fullVeh);
    saveFleet(list);
    return fullVeh;
  }

  function updateVehicle(id, patch) {
    if (!id || !patch) return null;
    var list = loadFleet();
    var idx = list.findIndex(function (v) { return v.id === id; });
    if (idx === -1) return null;
    var existing = list[idx];
    var merged = {};
    for (var k in existing) {
      if (existing.hasOwnProperty(k)) merged[k] = existing[k];
    }
    for (var p in patch) {
      if (patch.hasOwnProperty(p) && patch[p] !== undefined) merged[p] = patch[p];
    }
    merged.id = existing.id;
    var normalized = normalizeVehicle(merged, existing.id);
    if (!normalized.name) return null;
    list[idx] = normalized;
    saveFleet(list);
    return normalized;
  }

  function replaceVehicle(id, newVeh) {
    if (!id || !newVeh || !newVeh.name) return null;
    var list = loadFleet();
    var idx = list.findIndex(function (v) { return v.id === id; });
    if (idx === -1) return null;
    var newId = (newVeh.id && newVeh.id !== id) ? String(newVeh.id).trim() : ('veh_' + Date.now());
    // Ensure unique id if colliding with another entry
    if (list.some(function (v, i) { return i !== idx && v.id === newId; })) {
      newId = 'veh_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    }
    var normalized = normalizeVehicle(newVeh, newId);
    normalized.id = newId;
    if (!normalized.name) return null;
    clearDeletedMarker(normalized.id, normalized.name, normalized.regNo);
    list[idx] = normalized;
    saveFleet(list);
    return normalized;
  }

  function resetFleetToDefault() {
    var fresh = DEFAULT_FLEET.map(cloneVehicle);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(VEH_DELETED_KEY);
        localStorage.setItem(VEH_VERSION_KEY, FLEET_VERSION);
      }
    } catch (e) {}
    saveFleet(fresh);
    return fresh;
  }

  function findVehicle(idOrName, regNo) {
    var list = loadFleet();
    if (regNo) {
      var rQ = String(regNo).trim().toLowerCase();
      var byExplicitReg = list.find(function (v) {
        return v.regNo && v.regNo.toLowerCase() === rQ;
      });
      if (byExplicitReg) return byExplicitReg;
    }
    if (!idOrName) return null;
    var raw = String(idOrName).trim();
    var q = raw.toLowerCase();

    // 1. Exact ID match
    var byId = list.find(function (v) { return v.id && v.id.toLowerCase() === q; });
    if (byId) return byId;

    // 2. Exact Registration / Car Number match
    var byReg = list.find(function (v) { return v.regNo && v.regNo.toLowerCase() === q; });
    if (byReg) return byReg;

    // 3. Bracketed plate inside query, e.g. "Ertiga [8166]"
    var bracketMatch = raw.match(/\[([^\]]+)\]/);
    if (bracketMatch) {
      var bPlate = bracketMatch[1].trim().toLowerCase();
      var byBracket = list.find(function (v) { return v.regNo && v.regNo.toLowerCase() === bPlate; });
      if (byBracket) return byBracket;
    }

    // 4. Exact Name match
    var byName = list.find(function (v) { return v.name && v.name.toLowerCase() === q; });
    if (byName) return byName;

    // 5. Partial name / plate match
    return list.find(function (v) {
      if (v.name && v.name.toLowerCase().indexOf(q) !== -1) return true;
      if (v.name && q.indexOf(v.name.toLowerCase()) !== -1) return true;
      if (v.regNo && q.indexOf(v.regNo.toLowerCase()) !== -1) return true;
      return false;
    }) || null;
  }

  function loadDeliveryPoints() {
    var stored = null;
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(LOC_STORAGE_KEY);
        if (raw) stored = JSON.parse(raw);
      }
    } catch (e) {}

    if (!Array.isArray(stored) || stored.length === 0) {
      saveDeliveryPoints(DEFAULT_DELIVERY_POINTS, true);
      return DEFAULT_DELIVERY_POINTS.slice();
    }

    var merged = stored.slice();
    var hasChanges = false;
    DEFAULT_DELIVERY_POINTS.forEach(function (def) {
      var exists = merged.some(function (p) {
        return String(p).trim().toLowerCase() === def.toLowerCase();
      });
      if (!exists) {
        merged.push(def);
        hasChanges = true;
      }
    });

    if (hasChanges) {
      saveDeliveryPoints(merged, true);
    }
    return merged;
  }

  var isSyncingPoints = false;
  function saveDeliveryPoints(list, silent) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LOC_STORAGE_KEY, JSON.stringify(list));
        if (!silent && !isSyncingPoints && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          isSyncingPoints = true;
          try {
            window.dispatchEvent(new CustomEvent('sdr-delivery-points-updated', { detail: list }));
          } finally {
            isSyncingPoints = false;
          }
        }
      }
    } catch (e) {}
  }

  function addDeliveryPoint(pointName) {
    if (!pointName) return false;
    var name = String(pointName).trim();
    if (!name || name === 'Office / Self Pickup') return false;
    var list = loadDeliveryPoints();
    var exists = list.some(function (p) {
      return p.toLowerCase() === name.toLowerCase();
    });
    if (!exists) {
      list.push(name);
      saveDeliveryPoints(list);
      return true;
    }
    return false;
  }

  return {
    MONTHS: MONTHS,
    toDate: toDate,
    compute: compute,
    formatINR: formatINR,
    formatDateTime: formatDateTime,
    formatDateOnly: formatDateOnly,
    formatDuration: formatDuration,
    buildView: buildView,
    buildText: buildText,
    DEFAULT_FLEET: DEFAULT_FLEET,
    VEH_STORAGE_KEY: VEH_STORAGE_KEY,
    VEH_DELETED_KEY: VEH_DELETED_KEY,
    VEH_VERSION_KEY: VEH_VERSION_KEY,
    FLEET_VERSION: FLEET_VERSION,
    LOC_STORAGE_KEY: LOC_STORAGE_KEY,
    DEFAULT_DELIVERY_POINTS: DEFAULT_DELIVERY_POINTS,
    loadFleet: loadFleet,
    saveFleet: saveFleet,
    addVehicle: addVehicle,
    updateVehicle: updateVehicle,
    replaceVehicle: replaceVehicle,
    deleteVehicle: deleteVehicle,
    resetFleetToDefault: resetFleetToDefault,
    findVehicle: findVehicle,
    cloneVehicle: cloneVehicle,
    esc: esc,
    loadDeliveryPoints: loadDeliveryPoints,
    saveDeliveryPoints: saveDeliveryPoints,
    addDeliveryPoint: addDeliveryPoint
  };
});
