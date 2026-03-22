## Project Overview

This project is the frontend for the **Pouille Encoder Helper**, a web application designed to manage a video library and automate video compression. The application provides a user interface to interact with a backend service that handles video processing.

The frontend is a single-page application built with **React** and **TypeScript**, using **Vite** for the build tooling. The UI is constructed with **Tailwind CSS** and the **shadcn/ui** component library, which is evident from the file structure and dependencies.

The core functionalities, as guided by the `BACKEND_SPECS.md`, include:
-   **Dashboard:** Displaying statistics about video libraries and compression jobs.
-   **Profiles Management:** Creating, editing, and deleting compression profiles with specific rules (e.g., resolution, bitrate, codec).
-   **Libraries Management:** Adding, configuring, and scanning local server directories that contain video files.
-   **Video Listing:** Viewing videos within a library, their metadata, and their compression status.

## Building and Running

All commands should be executed from within the `app/` directory.

-   **Install dependencies:**
    ```bash
    npm install
    ```

-   **Run the development server:**
    Starts the app in development mode with hot-reloading.
    ```bash
    npm run dev
    ```

-   **Build for production:**
    Compiles and bundles the application for deployment.
    ```bash
    npm run build
    ```

-   **Lint the code:**
    Analyzes the code for style and syntax errors using ESLint.
    ```bash
    npm run lint
    ```

-   **Preview the production build:**
    Serves the production-built files locally.
    ```bash
    npm run preview
    ```

## Development Conventions

-   **Technology Stack:** The project uses React, TypeScript, Vite, and Tailwind CSS.
-   **UI Components:** The UI is built using components from the **shadcn/ui** library. To add new components, use the `shadcn-ui` CLI. Do not add components manually. The configuration is in `components.json`.
-   **Styling:** Styling is done primarily with Tailwind CSS utility classes. Custom CSS is minimal and located in `src/index.css` and `src/App.css`.
-   **State Management:** The application may use React context or hooks for state management, as seen in `src/hooks/useAppState.ts`.
-   **Code Quality:** ESLint is configured for code linting. Please run `npm run lint` to check for issues before committing changes.
-   **API Interaction:** The frontend interacts with a REST API as defined in `BACKEND_SPECS.md`. This file is the source of truth for all API endpoints and data models.
