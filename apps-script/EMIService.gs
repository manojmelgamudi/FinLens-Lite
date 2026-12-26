/**
 * EMIService.gs — Linked EMI Plan & Installment schedule engine for Expense Custom EMIs
 * and People (Lending / Borrowing) EMIs with interest/principal split & lump-sum payments.
 */
function getEMIPlans() {
  return readRecords_(CONFIG.SHEETS.EMI_PLANS).map(mapEMIPlanRow_);
}

function getEMISchedule(params) {
  var list = readRecords_(CONFIG.SHEETS.EMI_SCHEDULE).map(mapInstallmentRow_);
  if (params && params.emiPlanId) {
    list = list.filter(function(i) { return i.emiPlanId === params.emiPlanId; });
  }
  return list;
}

function createEMIPlanInternal_(params, planIdOverride, sourceTxIdOverride) {
  var hasPersonId = Boolean(String(params.personId || '').trim());
  var person = hasPersonId ? assertPersonExists_(params.personId) : null;
  var personIdOut = person ? person['Person ID'] : '';
  var personNameOut = person ? person['Name'] : String(params.personName || 'Personal Expense');

  var totalPrincipal = validatePositiveAmount_(params.totalPrincipal || params.purchaseAmount, false);
  var count = Math.max(1, Math.floor(Number(params.numberOfInstallments || 1)));
  var currency = validateCurrency_(params.currency || 'INR');
  var startDate = validateIsoDate_(params.startDate || params.firstDueDate, false);
  var firstDueDate = validateIsoDate_(params.firstDueDate || startDate, false);
  var now = new Date().toISOString();
  var planId = planIdOverride || generateNextId_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', 'EMI', 3);
  var calcMethod = params.calculationMethod === 'fixed_monthly' ? 'fixed_monthly' : 'fixed_count';
  var planCategory = String(params.planCategory || 'Expense');
  var interestRate = Math.max(0, Number(params.interestRate) || 0);

  var cf = Object.assign({}, params.customFields || {});
  cf.interestRate = interestRate;
  cf.loanRole = planCategory;
  if (!cf.paymentHistoryJson) {
    cf.paymentHistoryJson = '[]';
  }

  var planRecord = {
    'EMI Plan ID': planId,
    'Person ID': personIdOut,
    'Person Name': personNameOut,
    'Plan Name': String(params.planName || 'EMI Plan').trim(),
    'Plan Type': 'Fixed',
    'Calculation Method': calcMethod,
    'Plan Category': planCategory,
    'Source Transaction ID': String(sourceTxIdOverride || params.sourceTransactionId || ''),
    'Total Principal': totalPrincipal,
    'Installment Amount': validatePositiveAmount_(params.installmentAmount || (totalPrincipal / count), false),
    'Currency': currency,
    'Frequency': 'Monthly',
    'Custom Interval Days': 30,
    'Start Date': startDate,
    'First Due Date': firstDueDate,
    'Due Day': Number(params.dueDay || Number(firstDueDate.slice(8, 10)) || 1),
    'Number of Installments': count,
    'End Date': String(params.endDate || ''),
    'Interest': interestRate,
    'Processing Fee': 0,
    'Status': 'Active',
    'Notes': String(params.notes || ''),
    'Custom Fields JSON': JSON.stringify(cf),
    'Created At': now,
    'Updated At': now
  };
  appendRecordRow_(CONFIG.SHEETS.EMI_PLANS, planRecord);

  var schedule = params.installments || [];
  for (var i = 0; i < schedule.length; i++) {
    var item = schedule[i];
    var instId = planId + '-I' + ('0' + (i + 1)).slice(-2);
    var instCf = {
      monthIndex: item.monthIndex !== undefined ? Number(item.monthIndex) : i,
      principalComponent: Number(item.principalComponent !== undefined ? item.principalComponent : item.scheduledAmount) || 0,
      interestComponent: Number(item.interestComponent || 0),
      paidPrincipal: 0,
      paidInterest: 0
    };
    appendRecordRow_(CONFIG.SHEETS.EMI_SCHEDULE, {
      'Installment ID': instId,
      'EMI Plan ID': planId,
      'Person ID': personIdOut,
      'Person Name': personNameOut,
      'Installment Number': i + 1,
      'Due Date': validateIsoDate_(item.dueDate, false),
      'Scheduled Amount': validatePositiveAmount_(item.scheduledAmount, false),
      'Paid Amount': 0,
      'Remaining Amount': validatePositiveAmount_(item.scheduledAmount, false),
      'Currency': currency,
      'Status': item.status || 'Upcoming',
      'Linked Transaction IDs': '[]',
      'Paid Date': '',
      'Payment Method': '',
      'Reference Number': '',
      'Notes': '',
      'Custom Fields JSON': JSON.stringify(instCf),
      'Created At': now,
      'Updated At': now
    });
  }

  return { planRecord: planRecord, scheduleCount: schedule.length };
}

function createEMIPlan(params) {
  return withScriptLock_(function() {
    if (isOperationProcessed_(params.operationId)) {
      return { duplicate: true };
    }
    var created = createEMIPlanInternal_(params, '', '');
    logActivity_(
      params.operationId,
      'Owner',
      'EMIPlan',
      created.planRecord['EMI Plan ID'],
      'CREATE',
      'Created EMI Plan ' + created.planRecord['Plan Name'],
      created.planRecord
    );
    return { plan: mapEMIPlanRow_(created.planRecord), scheduleCount: created.scheduleCount };
  });
}

function createCustomEMIExpense(params) {
  return withScriptLock_(function() {
    if (isOperationProcessed_(params.operationId)) {
      return { duplicate: true };
    }
    var planId = generateNextId_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', 'EMI', 3);
    var purchaseAmount = validatePositiveAmount_(params.totalPrincipal || params.amount, false);
    var planName = String(params.planName || params.description || 'Custom EMI Purchase').trim();
    var txDate = validateIsoDate_(params.date || params.startDate, false);

    var tx = addTransaction({
      operationId: params.operationId + '-PURCHASE',
      personId: params.personId || '',
      personName: params.personName || 'Personal Expense',
      date: txDate,
      transactionType: 'Expense',
      transactionMode: 'EMI',
      description: planName,
      amount: purchaseAmount,
      currency: params.currency || 'INR',
      category: params.category || 'EMI Purchase',
      paymentMethod: params.paymentMethod || '',
      referenceNumber: params.referenceNumber || '',
      notes: params.notes || '',
      emiPlanId: planId,
      customFields: params.customFields || {}
    });

    var created = createEMIPlanInternal_(
      {
        personId: params.personId || '',
        personName: params.personName || 'Personal Expense',
        planName: planName,
        calculationMethod: params.calculationMethod || 'fixed_count',
        planCategory: 'Expense',
        totalPrincipal: purchaseAmount,
        installmentAmount: params.installmentAmount,
        interestRate: 0,
        currency: params.currency || 'INR',
        startDate: txDate,
        firstDueDate: params.firstDueDate || txDate,
        dueDay: params.dueDay,
        numberOfInstallments: params.numberOfInstallments,
        endDate: params.endDate,
        notes: params.notes || '',
        customFields: params.customFields || {},
        installments: params.installments || []
      },
      planId,
      tx.id
    );

    logActivity_(
      params.operationId,
      'Owner',
      'EMIPlan',
      planId,
      'CREATE',
      'Created Expense + Custom EMI "' + planName + '"',
      { transactionId: tx.id, planId: planId }
    );
    return {
      transaction: tx,
      plan: mapEMIPlanRow_(created.planRecord),
      scheduleCount: created.scheduleCount
    };
  });
}

function createPeopleEMI(params) {
  return withScriptLock_(function() {
    if (isOperationProcessed_(params.operationId)) {
      return { duplicate: true };
    }
    var planCategory = String(params.planCategory || 'Lending') === 'Borrowing' ? 'Borrowing' : 'Lending';
    var planId = generateNextId_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', 'EMI', 3);
    var purchaseAmount = validatePositiveAmount_(params.totalPrincipal || params.amount, false);
    var planName = String(params.planName || params.description || (planCategory + ' EMI')).trim();
    var txDate = validateIsoDate_(params.startDate || params.date, false);
    var mainTxType = planCategory === 'Borrowing' ? 'Borrowing' : 'Lending';

    var tx = addTransaction({
      operationId: params.operationId + '-MAIN',
      personId: params.personId || '',
      personName: params.personName || '',
      date: txDate,
      transactionType: mainTxType,
      transactionMode: 'EMI',
      description: String(params.description || planName).trim(),
      amount: purchaseAmount,
      currency: params.currency || 'INR',
      category: params.category || 'Personal Loan',
      paymentMethod: params.paymentMethod || '',
      referenceNumber: params.referenceNumber || '',
      notes: params.notes || '',
      emiPlanId: planId,
      customFields: params.customFields || {}
    });

    var created = createEMIPlanInternal_(
      {
        personId: params.personId || '',
        personName: params.personName || tx.personName,
        planName: planName,
        calculationMethod: params.calculationMethod || 'fixed_count',
        planCategory: planCategory,
        totalPrincipal: purchaseAmount,
        installmentAmount: params.installmentAmount,
        interestRate: Number(params.interestRate) || 0,
        currency: params.currency || 'INR',
        startDate: txDate,
        firstDueDate: params.firstDueDate || txDate,
        dueDay: params.dueDay,
        numberOfInstallments: params.numberOfInstallments,
        endDate: params.endDate,
        notes: params.notes || '',
        customFields: params.customFields || {},
        installments: params.installments || []
      },
      planId,
      tx.id
    );

    logActivity_(
      params.operationId,
      'Owner',
      'EMIPlan',
      planId,
      'CREATE',
      'Created ' + planCategory + ' EMI "' + planName + '"',
      { transactionId: tx.id, planId: planId }
    );
    return {
      transaction: tx,
      plan: mapEMIPlanRow_(created.planRecord),
      scheduleCount: created.scheduleCount
    };
  });
}

function attachEMIPlanToTransaction(params) {
  return withScriptLock_(function() {
    if (isOperationProcessed_(params.operationId)) {
      return { duplicate: true };
    }
    var sourceTxId = String(params.sourceTransactionId || '').trim();
    if (!sourceTxId) throw new Error('sourceTransactionId is required.');
    var existingTx = getTransaction({ id: sourceTxId });

    var planId = generateNextId_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', 'EMI', 3);
    var now = new Date().toISOString();

    updateRecordRowById_(CONFIG.SHEETS.TRANSACTIONS, 'Transaction ID', sourceTxId, {
      'Transaction Mode': 'EMI',
      'EMI Plan ID': planId,
      'Updated At': now
    });

    var planCategory = String(
      params.planCategory ||
      (existingTx.transactionType === 'Borrowing'
        ? 'Borrowing'
        : existingTx.transactionType === 'Lending'
        ? 'Lending'
        : 'Expense')
    );

    var created = createEMIPlanInternal_(
      {
        personId: params.personId || existingTx.personId,
        personName: params.personName || existingTx.personName,
        planName: params.planName || existingTx.description || (planCategory + ' EMI'),
        calculationMethod: params.calculationMethod || 'fixed_count',
        planCategory: planCategory,
        totalPrincipal: params.totalPrincipal || existingTx.amount,
        installmentAmount: params.installmentAmount,
        interestRate: Number(params.interestRate) || 0,
        currency: params.currency || existingTx.currency,
        startDate: params.startDate || existingTx.date,
        firstDueDate: params.firstDueDate || existingTx.date,
        dueDay: params.dueDay,
        numberOfInstallments: params.numberOfInstallments,
        endDate: params.endDate,
        notes: params.notes || existingTx.notes || '',
        customFields: params.customFields || {},
        installments: params.installments || []
      },
      planId,
      sourceTxId
    );

    logActivity_(
      params.operationId,
      'Owner',
      'EMIPlan',
      planId,
      'ATTACH',
      'Linked transaction ' + sourceTxId + ' to EMI plan ' + planId,
      { transactionId: sourceTxId, planId: planId }
    );
    return { plan: mapEMIPlanRow_(created.planRecord), scheduleCount: created.scheduleCount };
  });
}

function recordEMIPayment(params) {
  return withScriptLock_(function() {
    if (isOperationProcessed_(params.operationId)) {
      return { duplicate: true };
    }
    var paymentDate = validateIsoDate_(params.paymentDate, false);
    var plans = getEMIPlans();
    var scheduleRows = getEMISchedule({});
    var createdTransactions = [];
    var plan = null;
    for (var p = 0; p < plans.length; p++) {
      if (plans[p].id === params.emiPlanId) {
        plan = plans[p];
        break;
      }
    }

    var planCategory = (plan && plan.planCategory) ? plan.planCategory : 'Expense';
    var txType = planCategory === 'Lending' ? 'Income' : 'Expense';
    var category = txType === 'Expense' ? 'EMI Payment' : 'EMI Repayment';
    var paymentHistory = (plan && Array.isArray(plan.paymentHistory)) ? plan.paymentHistory.slice() : [];
    var isLumpSum = Boolean(params.isLumpSum) || params.monthIndex === null;

    if (isLumpSum && plan) {
      var amtLump = validatePositiveAmount_(params.amount, false);
      var totalPaidPrin = 0;
      for (var ph = 0; ph < paymentHistory.length; ph++) {
        totalPaidPrin += Number(paymentHistory[ph].principalComponent !== undefined ? paymentHistory[ph].principalComponent : paymentHistory[ph].amount) || 0;
      }
      var remPrin = Math.max(0, Math.round((plan.totalPrincipal - totalPaidPrin) * 100) / 100);
      if (remPrin <= 0.01) throw new Error('Loan principal is already fully paid.');
      var appliedLump = Math.min(amtLump, remPrin);

      var lumpTx = addTransaction({
        operationId: params.operationId + '-LUMP',
        personId: plan.personId || '',
        personName: plan.personName || 'Personal Expense',
        date: paymentDate,
        transactionType: txType,
        transactionMode: 'EMI',
        description: (params.planName || plan.planName || 'EMI') + ' · Lump-sum Payment',
        amount: appliedLump,
        currency: plan.currency,
        category: category,
        paymentMethod: params.paymentMethod || '',
        referenceNumber: params.referenceNumber || '',
        notes: params.notes || 'Lump-sum payment',
        emiPlanId: plan.id,
        emiInstallmentId: '',
        customFields: {
          emiLoanRole: planCategory,
          principalComponent: appliedLump,
          interestComponent: 0,
          isLumpSum: true,
          isEmiPayment: true
        }
      });
      createdTransactions.push(lumpTx);

      paymentHistory.push({
        id: 'PAY-' + lumpTx.id,
        transactionId: lumpTx.id,
        amount: appliedLump,
        principalComponent: appliedLump,
        interestComponent: 0,
        date: paymentDate,
        note: String(params.notes || 'Lump-sum payment'),
        monthIndex: null,
        paymentMethod: String(params.paymentMethod || ''),
        referenceNumber: String(params.referenceNumber || '')
      });

      var nextCfLump = Object.assign({}, plan.customFields || {}, {
        paymentHistoryJson: JSON.stringify(paymentHistory)
      });
      var newRemPrin = Math.max(0, Math.round((remPrin - appliedLump) * 100) / 100);
      updateRecordRowById_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', plan.id, {
        'Status': newRemPrin <= 0.01 ? 'Completed' : plan.status,
        'Custom Fields JSON': JSON.stringify(nextCfLump),
        'Updated At': new Date().toISOString()
      });

      // Keep persisted EMI Schedule rows coherent if completely settled
      if (newRemPrin <= 0.01) {
        var planRows = scheduleRows.filter(function(r) { return r.emiPlanId === plan.id; });
        for (var pr = 0; pr < planRows.length; pr++) {
          if (planRows[pr].remainingAmount > 0.01) {
            updateRecordRowById_(CONFIG.SHEETS.EMI_SCHEDULE, 'Installment ID', planRows[pr].id, {
              'Remaining Amount': 0,
              'Status': 'Paid',
              'Updated At': new Date().toISOString()
            });
          }
        }
      }

      logActivity_(params.operationId, 'Owner', 'EMIPayment', plan.id, 'PAYMENT', 'Recorded lump-sum EMI payment', createdTransactions);
      return { success: true, transactions: createdTransactions };
    }

    var allocations = params.allocations || [];
    if (!allocations.length) throw new Error('At least one installment allocation is required.');

    for (var a = 0; a < allocations.length; a++) {
      var alloc = allocations[a];
      var inst = null;
      for (var s = 0; s < scheduleRows.length; s++) {
        if (scheduleRows[s].id === alloc.installmentId) {
          inst = scheduleRows[s];
          break;
        }
      }
      if (!inst) throw new Error('Installment not found: ' + alloc.installmentId);
      if (inst.remainingAmount <= 0.01) throw new Error('Installment ' + inst.id + ' is already paid.');

      var amt = validatePositiveAmount_(alloc.appliedAmount, false);
      if (amt > inst.remainingAmount + 0.01) {
        amt = inst.remainingAmount;
      }

      var rate = plan ? Number(plan.interestRate || 0) : 0;
      var intComp = 0;
      if (rate > 0) {
        var schedInt = Number(inst.interestComponent || 0);
        var paidInt = Number(inst.paidInterest || 0);
        var remInt = Math.max(0, Math.round((schedInt - paidInt) * 100) / 100);
        intComp = Math.min(amt, remInt);
      }
      var prinComp = Math.max(0, Math.round((amt - intComp) * 100) / 100);
      var monthIdx = inst.monthIndex !== undefined ? Number(inst.monthIndex) : (inst.installmentNumber - 1);

      var tx = addTransaction({
        operationId: params.operationId + '-' + inst.id,
        personId: inst.personId || '',
        personName: inst.personName || (plan ? plan.personName : 'Personal Expense'),
        date: paymentDate,
        transactionType: txType,
        transactionMode: 'EMI',
        description: (params.planName || (plan ? plan.planName : 'EMI')) + ' · Installment #' + inst.installmentNumber,
        amount: amt,
        currency: inst.currency,
        category: category,
        paymentMethod: params.paymentMethod || '',
        referenceNumber: params.referenceNumber || '',
        notes: params.notes || '',
        emiPlanId: inst.emiPlanId,
        emiInstallmentId: inst.id,
        customFields: {
          emiLoanRole: planCategory,
          principalComponent: prinComp,
          interestComponent: intComp,
          monthIndex: monthIdx,
          isEmiPayment: true
        }
      });
      createdTransactions.push(tx);

      var newPaid = Math.round((inst.paidAmount + amt) * 100) / 100;
      var newPaidPrin = Math.round(((inst.paidPrincipal || 0) + prinComp) * 100) / 100;
      var newPaidInt = Math.round(((inst.paidInterest || 0) + intComp) * 100) / 100;
      var newRem = Math.max(0, Math.round((inst.scheduledAmount - newPaid) * 100) / 100);
      var newStatus = newRem <= 0.01 ? 'Paid' : 'Partial';
      var linked = inst.linkedTransactionIds.concat([tx.id]);
      var nextInstCf = Object.assign({}, inst.customFields || {}, {
        monthIndex: monthIdx,
        principalComponent: inst.principalComponent !== undefined ? inst.principalComponent : inst.scheduledAmount,
        interestComponent: inst.interestComponent || 0,
        paidPrincipal: newPaidPrin,
        paidInterest: newPaidInt
      });

      updateRecordRowById_(CONFIG.SHEETS.EMI_SCHEDULE, 'Installment ID', inst.id, {
        'Paid Amount': newPaid,
        'Remaining Amount': newRem,
        'Status': newStatus,
        'Linked Transaction IDs': JSON.stringify(linked),
        'Paid Date': paymentDate,
        'Payment Method': String(params.paymentMethod || inst.paymentMethod || ''),
        'Reference Number': String(params.referenceNumber || inst.referenceNumber || ''),
        'Notes': String(params.notes || inst.notes || ''),
        'Custom Fields JSON': JSON.stringify(nextInstCf),
        'Updated At': new Date().toISOString()
      });

      paymentHistory.push({
        id: 'PAY-' + tx.id,
        transactionId: tx.id,
        amount: amt,
        principalComponent: prinComp,
        interestComponent: intComp,
        date: paymentDate,
        note: String(params.notes || ''),
        monthIndex: monthIdx,
        paymentMethod: String(params.paymentMethod || ''),
        referenceNumber: String(params.referenceNumber || '')
      });
    }

    if (plan) {
      var updatedPlanInsts = getEMISchedule({ emiPlanId: plan.id });
      var allDone = updatedPlanInsts.length > 0 && updatedPlanInsts.every(function(item) {
        return item.remainingAmount <= 0.01;
      });
      var nextCf = Object.assign({}, plan.customFields || {}, {
        paymentHistoryJson: JSON.stringify(paymentHistory)
      });
      updateRecordRowById_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', plan.id, {
        'Status': allDone ? 'Completed' : plan.status,
        'Custom Fields JSON': JSON.stringify(nextCf),
        'Updated At': new Date().toISOString()
      });
    }

    logActivity_(params.operationId, 'Owner', 'EMIPayment', params.emiPlanId || '', 'PAYMENT', 'Recorded EMI payment', createdTransactions);
    return { success: true, transactions: createdTransactions };
  });
}

function updateEMIPaymentDetails(params) {
  return withScriptLock_(function() {
    if (isOperationProcessed_(params.operationId)) {
      return { duplicate: true };
    }
    var txId = String(params.transactionId || '').trim();
    var instId = String(params.installmentId || '').trim();
    var paymentDate = params.paymentDate ? validateIsoDate_(params.paymentDate, false) : '';
    var now = new Date().toISOString();

    if (txId) {
      var txUpdates = {
        'Payment Method': String(params.paymentMethod || ''),
        'Reference Number': String(params.referenceNumber || ''),
        'Reference / Notes': String(params.notes || ''),
        'Updated At': now
      };
      if (paymentDate) txUpdates['Date'] = paymentDate;
      updateRecordRowById_(CONFIG.SHEETS.TRANSACTIONS, 'Transaction ID', txId, txUpdates);
    }

    if (instId) {
      var instUpdates = {
        'Payment Method': String(params.paymentMethod || ''),
        'Reference Number': String(params.referenceNumber || ''),
        'Notes': String(params.notes || ''),
        'Updated At': now
      };
      if (paymentDate) instUpdates['Paid Date'] = paymentDate;
      updateRecordRowById_(CONFIG.SHEETS.EMI_SCHEDULE, 'Installment ID', instId, instUpdates);
    }

    logActivity_(params.operationId, 'Owner', 'EMIPayment', txId || instId, 'UPDATE', 'Updated EMI payment details', params);
    return { success: true };
  });
}

function updateInstallment(params) {
  return withScriptLock_(function() {
    var id = String(params.id || '').trim();
    var updates = {
      'Due Date': validateIsoDate_(params.dueDate, false),
      'Scheduled Amount': validatePositiveAmount_(params.scheduledAmount, false),
      'Remaining Amount': Math.max(0, Number(params.scheduledAmount) - Number(params.paidAmount || 0)),
      'Status': String(params.status || 'Pending'),
      'Notes': String(params.notes || ''),
      'Updated At': new Date().toISOString()
    };
    if (params.paidDate !== undefined) {
      updates['Paid Date'] = validateIsoDate_(params.paidDate, true);
    }
    updateRecordRowById_(CONFIG.SHEETS.EMI_SCHEDULE, 'Installment ID', id, updates);
    logActivity_(params.operationId, 'Owner', 'EMIInstallment', id, 'UPDATE', 'Updated installment ' + id, updates);
    return { success: true };
  });
}

function updateEMIPlanStatus_(planId, status, operationId) {
  return withScriptLock_(function() {
    updateRecordRowById_(CONFIG.SHEETS.EMI_PLANS, 'EMI Plan ID', planId, {
      'Status': status,
      'Updated At': new Date().toISOString()
    });
    logActivity_(operationId, 'Owner', 'EMIPlan', planId, 'STATUS', 'Set EMI plan status to ' + status, null);
    return { success: true };
  });
}

function pauseEMIPlan(params) { return updateEMIPlanStatus_(params.id, 'Paused', params.operationId); }
function resumeEMIPlan(params) { return updateEMIPlanStatus_(params.id, 'Active', params.operationId); }
function cancelEMIPlan(params) { return updateEMIPlanStatus_(params.id, 'Cancelled', params.operationId); }
function completeEMIPlan(params) { return updateEMIPlanStatus_(params.id, 'Completed', params.operationId); }

function mapEMIPlanRow_(row) {
  var cf = parseJsonSafe_(row['Custom Fields JSON'], {});
  var hist = [];
  if (cf && typeof cf.paymentHistoryJson === 'string' && cf.paymentHistoryJson) {
    hist = parseJsonSafe_(cf.paymentHistoryJson, []);
  }
  var interestCol = Number(row['Interest']);
  var interestRate = isFinite(interestCol) && interestCol > 0
    ? interestCol
    : (cf && isFinite(Number(cf.interestRate)) ? Math.max(0, Number(cf.interestRate)) : 0);

  return {
    id: String(row['EMI Plan ID'] || '').trim(),
    personId: String(row['Person ID'] || '').trim(),
    personName: String(row['Person Name'] || '').trim(),
    planName: String(row['Plan Name'] || '').trim(),
    planType: String(row['Plan Type'] || 'Fixed').trim() || 'Fixed',
    calculationMethod: String(row['Calculation Method'] || 'fixed_count').trim() || 'fixed_count',
    planCategory: String(row['Plan Category'] || 'Expense').trim() || 'Expense',
    sourceTransactionId: String(row['Source Transaction ID'] || '').trim(),
    totalPrincipal: Number(row['Total Principal']) || 0,
    installmentAmount: Number(row['Installment Amount']) || 0,
    interestRate: interestRate,
    currency: String(row['Currency'] || 'INR').trim() || 'INR',
    frequency: String(row['Frequency'] || 'Monthly').trim() || 'Monthly',
    customIntervalDays: Number(row['Custom Interval Days']) || 30,
    startDate: formatDateCell_(row['Start Date']),
    firstDueDate: formatDateCell_(row['First Due Date']),
    dueDay: Number(row['Due Day']) || 1,
    numberOfInstallments: Number(row['Number of Installments']) || 1,
    endDate: formatDateCell_(row['End Date']),
    status: String(row['Status'] || 'Active').trim() || 'Active',
    paymentHistory: Array.isArray(hist) ? hist : [],
    notes: String(row['Notes'] || '').trim(),
    customFields: cf,
    createdAt: String(row['Created At'] || ''),
    updatedAt: String(row['Updated At'] || '')
  };
}

function mapInstallmentRow_(row) {
  var cf = parseJsonSafe_(row['Custom Fields JSON'], {});
  var instNum = Number(row['Installment Number']) || 1;
  return {
    id: String(row['Installment ID'] || '').trim(),
    emiPlanId: String(row['EMI Plan ID'] || '').trim(),
    personId: String(row['Person ID'] || '').trim(),
    personName: String(row['Person Name'] || '').trim(),
    installmentNumber: instNum,
    monthIndex: (cf && cf.monthIndex !== undefined) ? Number(cf.monthIndex) : (instNum - 1),
    dueDate: formatDateCell_(row['Due Date']),
    scheduledAmount: Number(row['Scheduled Amount']) || 0,
    principalComponent: (cf && cf.principalComponent !== undefined) ? Number(cf.principalComponent) : (Number(row['Scheduled Amount']) || 0),
    interestComponent: (cf && cf.interestComponent !== undefined) ? Number(cf.interestComponent) : 0,
    paidAmount: Number(row['Paid Amount']) || 0,
    paidPrincipal: (cf && cf.paidPrincipal !== undefined) ? Number(cf.paidPrincipal) : (Number(row['Paid Amount']) || 0),
    paidInterest: (cf && cf.paidInterest !== undefined) ? Number(cf.paidInterest) : 0,
    remainingAmount: Number(row['Remaining Amount']) || 0,
    currency: String(row['Currency'] || 'INR').trim() || 'INR',
    status: String(row['Status'] || 'Upcoming').trim() || 'Upcoming',
    linkedTransactionIds: parseJsonSafe_(row['Linked Transaction IDs'], []),
    paidDate: formatDateCell_(row['Paid Date']),
    paymentMethod: String(row['Payment Method'] || '').trim(),
    referenceNumber: String(row['Reference Number'] || '').trim(),
    notes: String(row['Notes'] || '').trim(),
    customFields: cf,
    createdAt: String(row['Created At'] || ''),
    updatedAt: String(row['Updated At'] || '')
  };
}
