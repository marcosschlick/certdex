# Usage guide

## Initial profile setup

On the first launch, Certdex asks you to complete your profile before opening the main workspace. Fill in your required contact and location details, then save. After setup, you can switch between Documents, Chat, and Profile from the sidebar, and update your profile, documents folder, or profile photo (PNG, JPEG, GIF, or WebP) at any time.

To set your residence, select a country, then a state or department, then a city. These lists work offline. You can also enter a postal code and select **Look up postal code**. A Brazilian CEP can be looked up before choosing a country. A ZIP code and other shared formats need a country selection. Uruguay's lookup works offline. Online lookups send the country and postal code to the postal service.

## Registering a document

Open the Documents page and use the "Register a document" form.

1. Select a PDF, PNG, or JPG file.
2. Certdex hashes the file to check for duplicates, extracts its text (using OCR when needed), prefills deterministic fields with regular expressions, and sends the text to Ollama (`qwen3:1.7b`) when available.
3. Review the prefilled fields: type, title, role, dates, workload hours, city, country, validation code, and validation URL.
4. Add or edit the issuing organization, event, people (with their roles), and tags.
5. Click "Register document" to save the record and store a managed copy of the file.

You can edit or delete any saved document later from the Documents list.

## Searching and filtering

The Documents page provides a text search input and three dropdown filters:

- Search documents matches text across title, role, city, country, organization, event, people, and tags.
- Filter by type narrows the list to one document type (`certificate`, `course`, `article`, `proceedings`, `presentation`, `event`, `award`, `project`, `internship`, `monitoring`, or `other`).
- Filter by year and Filter by tag narrow the list by date year or assigned tag.

## Chat

Open Chat and ask about a document or start a general conversation. Certdex searches your catalog and uses the local Ollama model to answer in the selected language. You can ask a follow-up about a recent result. Relevant document cards include controls to open or reveal the file. Keyword search remains available when the local assistant is unavailable.

## Generating a PDF report

On the Documents page, apply any search or filters you want in the report, then click "Generate PDF report".

Certdex generates a PDF using your profile information, lists any active filters, includes a table of the visible documents (title, institution, date, and workload hours), and calculates the total workload hours.
