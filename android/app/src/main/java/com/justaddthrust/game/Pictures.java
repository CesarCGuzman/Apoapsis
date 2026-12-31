package com.justaddthrust.game;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/** Lends the latest picture to the app the player shares it with. Nobody else can ask, and nothing but that one file is ever handed out. */
public class Pictures extends ContentProvider {
    static File file(Context c) { return new File(c.getCacheDir(), "picture.jpg"); }
    static Uri uri(String name) { return new Uri.Builder().scheme("content").authority(BuildConfig.APPLICATION_ID + ".pictures").appendPath(name).build(); }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(file(getContext()), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] want, String where, String[] args, String order) {
        String[] cols = want == null ? new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE } : want;
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(cols[i]) ? uri.getLastPathSegment() : OpenableColumns.SIZE.equals(cols[i]) ? (Object) file(getContext()).length() : null;
        MatrixCursor c = new MatrixCursor(cols, 1);
        c.addRow(row);
        return c;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String where, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { return 0; }
}
