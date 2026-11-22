import { NextResponse } from "next/server";

const openapiSpec = {
  openapi: "3.0.0",
  info: {
    title: "NextUp API",
    version: "1.0.0",
    description: "API documentation for NextUp streaming platform",
  },
  servers: [
    {
      url: "http://localhost:3000",
      description: "Development server",
    },
  ],
  paths: {
    "/api/streams": {
      post: {
        summary: "Create a new stream",
        description: "Creates a new YouTube stream entry, owned by the authenticated user",
        tags: ["Streams"],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: {
                  url: {
                    type: "string",
                    format: "uri",
                    description: "YouTube URL (youtube.com/watch?v= or youtu.be/)",
                  },
                  title: {
                    type: "string",
                    description: "Optional display title for the stream",
                  },
                },
                example: {
                  url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                  title: "Never Gonna Give You Up",
                },
              },
            },
          },
        },
        responses: {
          "201": {
            description: "Stream created successfully",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    type: { type: "string", enum: ["Youtube", "Spotify"] },
                    url: { type: "string" },
                    extractedId: { type: "string" },
                    active: { type: "boolean" },
                    UserId: { type: "string" },
                  },
                },
              },
            },
          },
          "400": {
            description: "Invalid request - invalid URL, validation error, or could not extract video ID",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    message: {
                      type: "string",
                      examples: [
                        "Invalid YouTube URL or could not extract video ID",
                        "Invalid request data"
                      ]
                    },
                    errors: {
                      type: "array",
                      description: "Validation errors (only present for Zod validation errors)",
                      items: { type: "object" }
                    },
                  },
                  example: {
                    message: "Invalid YouTube URL or could not extract video ID"
                  },
                },
              },
            },
          },
          "401": {
            description: "Unauthorized - user not authenticated",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    message: { type: "string" },
                  },
                },
              },
            },
          },
          "404": {
            description: "User not found - the authenticated user no longer exists in the database",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    message: { 
                      type: "string",
                      example: "User not found"
                    },
                    error: {
                      type: "string",
                      example: "No user found with ID: 123e4567-e89b-12d3-a456-426614174000"
                    },
                  },
                  example: {
                    message: "User not found",
                    error: "No user found with ID: 123e4567-e89b-12d3-a456-426614174000"
                  },
                },
              },
            },
          },
          "500": {
            description: "Internal server error - database error, user not found, or other server issues",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    message: { 
                      type: "string",
                      example: "Error While adding a stream"
                    },
                    error: {
                      type: "string",
                      description: "Detailed error message",
                      example: "User not found or database connection error"
                    },
                    errorType: {
                      type: "string",
                      description: "Type of error",
                      example: "PrismaClientKnownRequestError"
                    },
                  },
                  example: {
                    message: "Error While adding a stream",
                    error: "Foreign key constraint failed on the field: UserId",
                    errorType: "PrismaClientKnownRequestError"
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
  },
  tags: [
    {
      name: "Streams",
      description: "Stream management endpoints",
    },
  ],
};

export async function GET() {
  return NextResponse.json(openapiSpec);
}


