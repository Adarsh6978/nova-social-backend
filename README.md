# Nova Social Backend - Deployment Guide

This is a separate program from the Minecraft mod. It runs 24/7 on the
internet, and every player's game will connect out to it directly -
that's what lets friends on completely different Minecraft servers see
each other.

## What's in this folder
| File | What it does |
|---|---|
| `server.js` | The actual backend - all the logic |
| `package.json` | Tells the hosting platform what this project needs to run |
| `.gitignore` | Housekeeping - tells GitHub to skip files it doesn't need |

## Step 1: Create a free GitHub account (skip if you already have one)
Go to **https://github.com/signup** and follow the prompts.

## Step 2: Create a new repository
1. Go to **https://github.com/new**
2. Repository name: `nova-social-backend`
3. Keep it **Public** (Render's free tier needs this)
4. Click **Create repository**

## Step 3: Upload these files
On the new repository's page:
1. Click **"uploading an existing file"** (a link in the middle of the page)
2. Drag in all the files from this folder: `server.js`, `package.json`, `.gitignore`
3. Scroll down, click **Commit changes**

## Step 4: Create a free Render account
Go to **https://render.com** → **Get Started** → sign up with your GitHub account (easiest - one click, no separate password).

## Step 5: Create the Web Service
1. On Render's dashboard, click **New +** → **Web Service**
2. Find and select your `nova-social-backend` repository → **Connect**
3. Fill in:
   - **Name:** `nova-social-backend` (or anything you like - this becomes part of your URL)
   - **Region:** whichever is closest to you
   - **Branch:** `main`
   - **Build Command:** `npm install` (usually filled in automatically)
   - **Start Command:** `npm start` (usually filled in automatically)
   - **Instance Type:** **Free**
4. Click **Deploy Web Service**

## Step 6: Wait and get your address
Render will show a live log while it builds and starts your server - takes 1-3 minutes. When it's done, you'll see:
```
Nova Social backend listening on port ...
```
At the top of the page, Render shows your service's public address, something like:
```
https://nova-social-backend-xxxx.onrender.com
```
**Copy this URL and send it to me** - the mod needs to be told this address so it knows where to connect.

## Good to know
- **Free tier sleeps after 15 minutes with no traffic**, and takes 30-60 seconds to wake back up on the next connection. That means the very first friend request or message after a quiet period might feel slow - totally normal, not a bug.
- **Data can reset on redeploys.** This uses a simple file for storage rather than a full database, which is fine to start, but isn't guaranteed to survive every update. We can upgrade this to a real database later without much trouble.
- This never asked for a credit card anywhere - if Render prompts for one, you've clicked into a paid tier by mistake; the Free instance type doesn't need it.
