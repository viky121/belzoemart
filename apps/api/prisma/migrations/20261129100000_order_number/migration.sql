-- Shop-facing running order number (shown as BEL-0000001). Existing orders are numbered oldest first.
CREATE SEQUENCE "orders_orderNumber_seq";
ALTER TABLE "orders" ADD COLUMN "orderNumber" INTEGER;

UPDATE "orders" o
SET "orderNumber" = n.rn
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt", id) AS rn FROM "orders") n
WHERE o.id = n.id;

SELECT setval('"orders_orderNumber_seq"', COALESCE((SELECT MAX("orderNumber") FROM "orders"), 0) + 1, false);

ALTER TABLE "orders" ALTER COLUMN "orderNumber" SET DEFAULT nextval('"orders_orderNumber_seq"');
ALTER TABLE "orders" ALTER COLUMN "orderNumber" SET NOT NULL;
ALTER SEQUENCE "orders_orderNumber_seq" OWNED BY "orders"."orderNumber";
CREATE UNIQUE INDEX "orders_orderNumber_key" ON "orders"("orderNumber");
