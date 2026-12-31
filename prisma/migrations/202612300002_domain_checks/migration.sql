ALTER TABLE "Client" ADD CONSTRAINT "client_document_by_type" CHECK (
  ("type" = 'PERSON' AND "taxId" ~ '^[0-9]{8}$') OR
  ("type" = 'COMPANY' AND "taxId" ~ '^[0-9]{11}$')
);
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "calendar_valid_interval" CHECK ("endAt" > "startAt");
ALTER TABLE "Project" ADD CONSTRAINT "project_valid_schedule" CHECK ("endOn" >= "startOn");
ALTER TABLE "Project" ADD CONSTRAINT "project_budget_progress" CHECK ("budget" >= 0 AND "progress" BETWEEN 0 AND 100);
ALTER TABLE "Income" ADD CONSTRAINT "income_valid_amount_dates" CHECK ("amount" > 0 AND "dueOn" >= "bookedOn" AND ("settledOn" IS NULL OR "settledOn" >= "bookedOn"));
ALTER TABLE "Expense" ADD CONSTRAINT "expense_valid_amount_dates" CHECK ("amount" > 0 AND "dueOn" >= "bookedOn" AND ("settledOn" IS NULL OR "settledOn" >= "bookedOn"));
ALTER TABLE "Quotation" ADD CONSTRAINT "quotation_percentages" CHECK ("taxPct" BETWEEN 0 AND 100 AND "discountPct" BETWEEN 0 AND 100);
ALTER TABLE "QuotationItem" ADD CONSTRAINT "quotation_item_positive" CHECK ("quantity" > 0 AND "unitPrice" >= 0);
