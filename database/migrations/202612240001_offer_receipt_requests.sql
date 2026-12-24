CREATE TABLE offer_receipt_requests (
  transaction_id uuid PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE,
  offer_id uuid NOT NULL,
  title text NOT NULL,
  due numeric(10,2) NOT NULL CHECK (due > 0),
  terms jsonb NOT NULL
);
CREATE INDEX offer_receipt_offer_idx ON offer_receipt_requests(offer_id);
