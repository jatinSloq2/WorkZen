-- Dev only: a second database for tests, and permission for Prisma's shadow database.
CREATE DATABASE IF NOT EXISTS work_platform_test;
GRANT ALL PRIVILEGES ON *.* TO 'work'@'%';
FLUSH PRIVILEGES;
